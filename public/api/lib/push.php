<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * Web Push: phone/desktop notifications for new hearts, comments and weekly reports, with
 * the count of what is new on the app icon (badge). Standard Web Push (RFC 8030/8291/8292)
 * written with openssl, no library: the VAPID key pair lives in app_settings (one per
 * database, so staging and production keep their own), each device's subscription in
 * push_subs. Messages are queued during a request and sent once the reply has gone out.
 */

const PUSH_SUBJECT = 'https://bibleqt.org';
const PUSH_TTL = 86400; // a phone that is off for a day still gets it
const PUSH_DEVICES_MAX = 10;
/** Push services browsers use. Endpoints elsewhere are refused, so the server never posts to an arbitrary URL. */
const PUSH_HOSTS = ['fcm.googleapis.com', 'web.push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'];

function b64u_enc(string $s): string
{
    return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
}

function b64u_dec(string $s): string
{
    $out = base64_decode(strtr($s, '-_', '+/'), true);
    return $out === false ? '' : $out;
}

/** An uncompressed P-256 point (65 bytes) as a PEM public key openssl can load. */
function push_point_pem(string $point): string
{
    $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $point;
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

/** The public point of an EC key, uncompressed (0x04 || x || y). */
function push_key_point(OpenSSLAsymmetricKey $key): string
{
    $ec = openssl_pkey_get_details($key)['ec'];
    return "\x04" . str_pad($ec['x'], 32, "\0", STR_PAD_LEFT) . str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
}

function push_new_key(): OpenSSLAsymmetricKey
{
    $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
    if ($key === false) {
        throw new RuntimeException('EC key generation failed: ' . openssl_error_string());
    }
    return $key;
}

/** This server's VAPID key pair: [private key, public point]. Made on first use. */
function push_vapid(): array
{
    static $pair = null;
    if ($pair !== null) {
        return $pair;
    }
    $pem = setting_get('vapid_private');
    if ($pem === '') {
        openssl_pkey_export(push_new_key(), $pem);
        // Two first requests at once: the first key written wins, both use it.
        db()->prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)')
            ->execute(['vapid_private', $pem, now()]);
        $pem = setting_get('vapid_private');
    }
    $key = openssl_pkey_get_private($pem);
    return $pair = [$key, push_key_point($key)];
}

/** The payload encrypted for one subscription (RFC 8291, aes128gcm). */
function push_encrypt(string $payload, string $uaPublic, string $auth): string
{
    $eph = push_new_key();
    $asPublic = push_key_point($eph);
    $shared = openssl_pkey_derive(openssl_pkey_get_public(push_point_pem($uaPublic)), $eph);
    if ($shared === false) {
        throw new RuntimeException('ECDH failed');
    }
    $ikm = hash_hkdf('sha256', $shared, 32, "WebPush: info\0" . $uaPublic . $asPublic, $auth);
    $salt = random_bytes(16);
    $cek = hash_hkdf('sha256', $ikm, 16, "Content-Encoding: aes128gcm\0", $salt);
    $nonce = hash_hkdf('sha256', $ikm, 12, "Content-Encoding: nonce\0", $salt);
    $cipher = openssl_encrypt($payload . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
    return $salt . pack('N', 4096) . chr(65) . $asPublic . $cipher . $tag;
}

/** An ES256 signature from openssl (DER) as JWS wants it: r || s, 32 bytes each. */
function push_der_to_raw(string $der): string
{
    $off = 2;
    $out = '';
    for ($i = 0; $i < 2; $i++) {
        $len = ord($der[$off + 1]);
        $out .= str_pad(ltrim(substr($der, $off + 2, $len), "\0"), 32, "\0", STR_PAD_LEFT);
        $off += 2 + $len;
    }
    return $out;
}

/** The VAPID Authorization header for one push service (RFC 8292). */
function push_vapid_header(string $endpoint): string
{
    static $cache = [];
    $p = parse_url($endpoint);
    $aud = $p['scheme'] . '://' . $p['host'];
    if (!isset($cache[$aud])) {
        [$key, $pub] = push_vapid();
        $jwt = b64u_enc(json_encode(['typ' => 'JWT', 'alg' => 'ES256']))
            . '.' . b64u_enc(json_encode(['aud' => $aud, 'exp' => time() + 12 * 3600, 'sub' => PUSH_SUBJECT]));
        openssl_sign($jwt, $der, $key, OPENSSL_ALGO_SHA256);
        $cache[$aud] = 'vapid t=' . $jwt . '.' . b64u_enc(push_der_to_raw($der)) . ', k=' . b64u_enc($pub);
    }
    return $cache[$aud];
}

function push_endpoint_ok(string $endpoint): bool
{
    $p = parse_url($endpoint);
    if (($p['scheme'] ?? '') !== 'https' || empty($p['host']) || isset($p['user']) || isset($p['port'])) {
        return false;
    }
    $host = strtolower($p['host']);
    foreach (PUSH_HOSTS as $h) {
        if ($host === $h || str_ends_with($host, '.' . $h)) {
            return true;
        }
    }
    return false;
}

/** What the app icon shows: hearts, comments and messages not yet seen. */
function push_badge(int $uid): int
{
    return count_new_likes($uid) + count_new_comments($uid) + count_new_reports($uid);
}

/**
 * Queue a notification for a member's devices; it goes out when the request ends.
 * $msg: title, body, url (an app hash such as '#me/notes'), tag (same tag replaces the
 * earlier notification), renotify (sound again when replacing).
 */
function push_notify(int $uid, array $msg): void
{
    static $registered = false;
    $GLOBALS['push_queue'][$uid . '|' . ($msg['tag'] ?? '')] = [$uid, $msg]; // the latest per tag is enough
    if (!$registered) {
        $registered = true;
        register_shutdown_function('push_flush');
    }
}

function push_pending(): bool
{
    return !empty($GLOBALS['push_queue']) || !empty($GLOBALS['notice_due']);
}

/** Send what was queued. Runs after the reply (see json_out), so it never slows a tap down. */
function push_flush(): void
{
    $queue = $GLOBALS['push_queue'] ?? [];
    $GLOBALS['push_queue'] = [];
    if (!$queue) {
        return;
    }
    ignore_user_abort(true);
    try {
        $jobs = [];
        $st = db()->prepare('SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?');
        foreach ($queue as [$uid, $msg]) {
            $st->execute([$uid]);
            $subs = $st->fetchAll();
            if (!$subs) {
                continue;
            }
            $payload = json_encode($msg + ['badge' => push_badge($uid)], JSON_UNESCAPED_UNICODE);
            foreach ($subs as $s) {
                $jobs[] = [$s, $payload, $msg['tag'] ?? ''];
            }
        }
        foreach (array_chunk($jobs, NOTICE_PUSH_CHUNK) as $chunk) { // a large 공동체 can have many devices
            push_send_all($chunk);
        }
    } catch (Throwable $e) {
        error_log('push: ' . $e->getMessage());
    }
}

/** POST every job at once; drop subscriptions the push service says are gone. Returns status codes by sub id. */
function push_send_all(array $jobs): array
{
    if (!$jobs) {
        return [];
    }
    $mh = curl_multi_init();
    $handles = [];
    foreach ($jobs as [$sub, $payload, $tag]) {
        try {
            $body = push_encrypt($payload, b64u_dec($sub['p256dh']), b64u_dec($sub['auth']));
        } catch (Throwable $e) {
            error_log('push encrypt for sub ' . $sub['id'] . ': ' . $e->getMessage());
            continue;
        }
        $headers = [
            'Content-Type: application/octet-stream',
            'Content-Encoding: aes128gcm',
            'TTL: ' . PUSH_TTL,
            'Urgency: normal',
            'Authorization: ' . push_vapid_header($sub['endpoint']),
        ];
        if ($tag !== '' && preg_match('/^[A-Za-z0-9_-]{1,32}$/', $tag)) {
            $headers[] = 'Topic: ' . $tag; // an undelivered one with the same topic is replaced
        }
        $ch = curl_init($sub['endpoint']);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => 8,
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_2TLS,
        ]);
        curl_multi_add_handle($mh, $ch);
        $handles[(int) $sub['id']] = $ch;
    }
    do {
        $status = curl_multi_exec($mh, $running);
        if ($running) {
            curl_multi_select($mh, 1.0);
        }
    } while ($running && $status === CURLM_OK);

    $codes = [];
    $gone = [];
    $ok = [];
    foreach ($handles as $id => $ch) {
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $codes[$id] = $code;
        if ($code === 404 || $code === 410) {
            $gone[] = $id; // unsubscribed or expired on the device
        } elseif ($code >= 200 && $code < 300) {
            $ok[] = $id;
        } else {
            error_log("push sub {$id}: HTTP {$code} " . curl_error($ch) . ' ' . substr((string) curl_multi_getcontent($ch), 0, 200));
        }
        curl_multi_remove_handle($mh, $ch);
    }
    curl_multi_close($mh);
    if ($gone) {
        db()->prepare('DELETE FROM push_subs WHERE id IN (' . implode(',', array_fill(0, count($gone), '?')) . ')')->execute($gone);
    }
    if ($ok) {
        db()->prepare('UPDATE push_subs SET last_ok_at = ? WHERE id IN (' . implode(',', array_fill(0, count($ok), '?')) . ')')
            ->execute([now(), ...$ok]);
    }
    return $codes;
}

// ---------- events ----------

/** A heart on a shared note: tell its writer, with how many hearts are new. */
function push_note_liked(int $noteId, array $from): void
{
    $st = db()->prepare('SELECT user_id, kind FROM notes WHERE id = ?');
    $st->execute([$noteId]);
    $n = $st->fetch();
    if (!$n || (int) $n['user_id'] === (int) $from['id']) {
        return;
    }
    $owner = (int) $n['user_id'];
    $fresh = count_new_likes($owner);
    $kind = ['meditation' => '묵상', 'thanks' => '감사'][$n['kind']] ?? '나눔';
    push_notify($owner, [
        'title' => '하트가 도착했어요 ❤️',
        'body' => "{$from['name']}님이 나의 {$kind}에 하트를 보냈어요." . ($fresh > 1 ? " (새 하트 {$fresh}개)" : ''),
        'url' => '#me/notes',
        'tag' => 'likes',
    ]);
}

/** A comment on a shared note: tell its writer (not when writing on one's own note). */
function push_note_commented(int $noteId, array $from, string $body): void
{
    $st = db()->prepare('SELECT user_id FROM notes WHERE id = ?');
    $st->execute([$noteId]);
    $owner = $st->fetchColumn();
    if ($owner === false || (int) $owner === (int) $from['id']) {
        return;
    }
    $text = preg_replace('/\s+/u', ' ', trim($body)) ?? '';
    push_notify((int) $owner, [
        'title' => "{$from['name']}님이 댓글을 남겼어요 💬",
        'body' => mb_strlen($text) > 80 ? mb_substr($text, 0, 80) . '…' : $text,
        'url' => '#me/comments',
        'tag' => 'comments',
        'renotify' => true,
    ]);
}

/** A weekly report just landed in 메시지 수신함. */
function push_report_arrived(int $uid, string $title): void
{
    push_notify($uid, [
        'title' => '주간 묵상 리포트가 도착했어요 📬',
        'body' => $title !== '' ? $title : '내 기록 > 메시지 수신함에서 확인해 보세요.',
        'url' => '#me/inbox',
        'tag' => 'report',
        'renotify' => true,
    ]);
}

// ---------- routes ----------

function route_push_key(): void
{
    json_out(['key' => b64u_enc(push_vapid()[1])]);
}

/** This device wants notifications for the signed-in member (a device moves with whoever signs in). */
function route_push_subscribe(): void
{
    $u = require_user();
    $in = input();
    $endpoint = (string) ($in['endpoint'] ?? '');
    $p256dh = (string) ($in['keys']['p256dh'] ?? '');
    $auth = (string) ($in['keys']['auth'] ?? '');
    if (strlen($endpoint) > 1000 || !push_endpoint_ok($endpoint) || strlen(b64u_dec($p256dh)) !== 65 || strlen(b64u_dec($auth)) !== 16) {
        fail('이 기기의 알림 정보를 확인하지 못했어요.');
    }
    $ua = mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 300);
    $db = db();
    $db->prepare(<<<'SQL'
        INSERT INTO push_subs (user_id, endpoint, p256dh, auth, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
            user_agent = excluded.user_agent
        SQL)->execute([$u['id'], $endpoint, $p256dh, $auth, $ua, now()]);
    // Keep the newest devices only.
    $db->prepare('DELETE FROM push_subs WHERE user_id = ? AND id NOT IN (SELECT id FROM push_subs WHERE user_id = ? ORDER BY id DESC LIMIT ' . PUSH_DEVICES_MAX . ')')
        ->execute([$u['id'], $u['id']]);
    json_out(['ok' => true]);
}

/** Stop notifications on this device (turned off, or signing out). */
function route_push_unsubscribe(): void
{
    $u = require_user();
    db()->prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?')->execute([(string) (input()['endpoint'] ?? ''), $u['id']]);
    json_out(['ok' => true]);
}

/** "테스트 알림": sent right away to the member's own devices, with the result. */
function route_push_test(): void
{
    $u = require_user();
    rate_limit('push_test', 'u' . $u['id'], 5, 600, '테스트 알림을 너무 자주 보냈어요. 잠시 후 다시 시도해 주세요.');
    $st = db()->prepare('SELECT id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?');
    $st->execute([$u['id']]);
    $payload = json_encode([
        'title' => 'BibleQT 알림이 켜졌어요 🔔',
        'body' => '하트, 댓글, 주간 리포트가 오면 이렇게 알려 드릴게요.',
        'url' => '#me',
        'tag' => 'test',
        'renotify' => true,
        'badge' => push_badge((int) $u['id']),
    ], JSON_UNESCAPED_UNICODE);
    $codes = push_send_all(array_map(fn ($s) => [$s, $payload, 'test'], $st->fetchAll()));
    $sent = count(array_filter($codes, fn ($c) => $c >= 200 && $c < 300));
    json_out(['devices' => count($codes), 'sent' => $sent]);
}
