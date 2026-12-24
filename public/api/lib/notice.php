<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * 공지: a Markdown message from an admin to every member. It is kept in each member's
 * 내 기록 > 메시지 수신함 (rendered there), and devices with notifications on get a push with
 * the title and a plain-text excerpt — notifications can't show formatting.
 *
 * A scheduled 공지 is sent by whichever comes first after its time: the GitHub workflow that
 * waits for it (scheduled-notice.yml) or anyone opening the site (notice_nudge). The host has no cron.
 */

const NOTICE_TITLE_MAX = 60;
const NOTICE_BODY_MAX = 5000;
const NOTICE_PUSH_CHUNK = 50;

const NOTICE_SCHEDULE_DAYS = 365;

/**
 * A notice is for whoever was a member when it was sent (n = notices, u = users); one still
 * waiting for its time (scheduled_at) is for no one yet. created_at becomes the moment it is sent.
 */
const NOTICE_FOR_MEMBER = 'n.scheduled_at IS NULL AND n.created_at >= u.created_at';

function count_new_notices(int $uid): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM notices n JOIN users u ON u.id = ? WHERE ' . NOTICE_FOR_MEMBER . '
        AND NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = u.id)');
    $st->execute([$uid]);
    return (int) $st->fetchColumn();
}

/** Markdown as one line of plain text, for the notification itself. */
function notice_excerpt(string $md, int $max = 110): string
{
    $s = preg_replace([
        '/!\[[^\]\n]*\]\([^\s)]+\)/u',                          // images
        '/\[([^\]\n]+)\]\([^\s)]+\)/u',                         // links: keep the words
        '/^\s*(?:#{1,3}\s+|>\s?|[-*+]\s+)/mu',                  // headings, quotes, bullets
        '/^\s*(?:-\s*){3,}$/mu',                                // rules
        '/\*\*(.+?)\*\*|==(.+?)==|~~(.+?)~~|\*(?=\S)(.+?)\*/u', // emphasis
        '/\\\\([\\\\*=~_[\]()#>`!-])/u',                        // escapes
        '/\s+/u',
    ], ['', '$1', '', '', '$1$2$3$4', '$1', ' '], $md) ?? $md;
    $s = trim($s);
    return mb_strlen($s) > $max ? mb_substr($s, 0, $max) . '…' : $s;
}

/** The button's target: a page of this app (kept as its #hash, so it works on staging too) or an https link. */
function notice_link(string $url): string
{
    if ($url === '') {
        return '';
    }
    if (preg_match('~^(?:https?://(?:www\.)?bibleqt\.org/?(?:_stage/?)?)?(#[^\s"<>]*)$~i', $url, $m)) {
        return $m[1];
    }
    if (preg_match('~^https?://(?:www\.)?bibleqt\.org/?(?:_stage/?)?$~i', $url)) {
        return '#';
    }
    if (preg_match('~^https://[^\s"<>]+$~i', $url) && filter_var($url, FILTER_VALIDATE_URL) !== false) {
        return $url;
    }
    fail('버튼 링크를 확인해 주세요. BibleQT 화면 주소나 https:// 로 시작하는 주소를 넣을 수 있어요.');
}

/** Send one message to these subscriptions, each with its member's own badge count: [devices, delivered]. */
function notice_push(array $subs, array $msg): array
{
    $sent = 0;
    $badges = [];
    foreach (array_chunk($subs, NOTICE_PUSH_CHUNK) as $chunk) {
        $jobs = [];
        foreach ($chunk as $s) {
            $uid = (int) $s['user_id'];
            $badges[$uid] ??= push_badge($uid);
            $jobs[] = [$s, json_encode($msg + ['badge' => $badges[$uid]], JSON_UNESCAPED_UNICODE), $msg['tag']];
        }
        $sent += count(array_filter(push_send_all($jobs), fn ($c) => $c >= 200 && $c < 300));
    }
    return [count($subs), $sent];
}

/**
 * Put a waiting notice in everyone's inbox and notify their devices: [devices, delivered], or
 * null when it is not waiting any more — claimed first, so it goes out once however many ask.
 */
function notice_deliver(int $id): ?array
{
    $db = db();
    $st = $db->prepare('UPDATE notices SET scheduled_at = NULL, created_at = ? WHERE id = ? AND scheduled_at IS NOT NULL');
    $st->execute([now(), $id]);
    if ($st->rowCount() === 0) {
        return null;
    }
    // Finish even if whoever set this off closes the page while notifications are going out.
    ignore_user_abort(true);
    set_time_limit(120);
    $st = $db->prepare('SELECT title, body FROM notices WHERE id = ?');
    $st->execute([$id]);
    $n = $st->fetch();
    $st->closeCursor(); // don't hold a read lock while notifications go out
    $subs = $db->query('SELECT id, user_id, endpoint, p256dh, auth FROM push_subs ORDER BY id')->fetchAll();
    [$devices, $sent] = notice_push($subs, ['title' => $n['title'], 'body' => notice_excerpt($n['body']),
        'renotify' => true, 'url' => "#me/inbox/n{$id}", 'tag' => "notice-{$id}"]);
    $db->prepare('UPDATE notices SET devices = ?, delivered = ? WHERE id = ?')->execute([$devices, $sent, $id]);
    return [$devices, $sent];
}

/** Send every scheduled notice whose time has come; returns how many went out. */
function notice_run(): int
{
    $st = db()->prepare('SELECT id FROM notices WHERE scheduled_at <= ? ORDER BY scheduled_at, id');
    $st->execute([now()]);
    return count(array_filter($st->fetchAll(PDO::FETCH_COLUMN), fn ($id) => notice_deliver((int) $id) !== null));
}

/** On a page load: if a notice is due, send it once this reply has gone out (see json_out). */
function notice_nudge(): void
{
    $st = db()->prepare('SELECT 1 FROM notices WHERE scheduled_at <= ? LIMIT 1');
    $st->execute([now()]);
    if ($st->fetchColumn() === false) {
        return;
    }
    $GLOBALS['notice_due'] = true;
    register_shutdown_function(function (): void {
        try {
            notice_run();
        } catch (Throwable $e) {
            error_log('scheduled notice: ' . $e->getMessage());
        }
    });
}

/** Public and harmless: sends only what is due, and says in how many seconds the next one is (null = none). */
function route_notice_cron(): void
{
    rate_limit('notice_cron', ip_hash(), 60, 3600, '요청이 너무 많아요.');
    $sent = notice_run();
    $next = db()->query('SELECT MIN(scheduled_at) FROM notices WHERE scheduled_at IS NOT NULL')->fetchColumn();
    json_out(['sent' => $sent, 'next_in' => $next ? max(0, strtotime($next) - time()) : null]);
}

// ---------- admin ----------

function route_admin_notices(): void
{
    require_admin();
    $one = fn (string $sql) => (int) db()->query($sql)->fetchColumn();
    $rows = db()->query('SELECT n.id, n.title, n.body, n.link, n.link_label, n.created_at, n.scheduled_at, n.devices, n.delivered,
            (SELECT COUNT(*) FROM users u WHERE ' . NOTICE_FOR_MEMBER . ') AS members,
            (SELECT COUNT(*) FROM notice_reads r WHERE r.notice_id = n.id) AS reads
        FROM notices n ORDER BY n.scheduled_at IS NULL, n.scheduled_at, n.created_at DESC, n.id DESC LIMIT 100')->fetchAll();
    foreach ($rows as &$r) {
        foreach (['id', 'devices', 'delivered', 'members', 'reads'] as $k) {
            $r[$k] = (int) $r[$k];
        }
    }
    json_out([
        'audience' => [
            'members' => $one('SELECT COUNT(*) FROM users'),
            'push_members' => $one('SELECT COUNT(DISTINCT user_id) FROM push_subs'),
            'devices' => $one('SELECT COUNT(*) FROM push_subs'),
        ],
        'notices' => $rows,
    ]);
}

/**
 * Send to everyone now, or at send_at (Unix time) when given; id = a waiting notice to change
 * instead of adding one. With test: only a notification to the admin's own devices, nothing kept.
 */
function route_admin_notice_send(): void
{
    $u = require_admin();
    $title = text_in('title', NOTICE_TITLE_MAX, '제목');
    $body = text_in('body', NOTICE_BODY_MAX, '내용');
    $link = notice_link(text_in('link', 500, '버튼 링크'));
    $label = text_in('link_label', 30, '버튼 이름');
    if ($title === '' || $body === '') {
        fail('제목과 내용을 입력해 주세요.');
    }
    $db = db();

    if (!empty(input()['test'])) {
        $st = $db->prepare('SELECT id, user_id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?');
        $st->execute([$u['id']]);
        $subs = $st->fetchAll();
        if (!$subs) {
            fail('이 계정에 알림을 켠 기기가 없어요. 휴대폰에서 계정 관리 > 알림을 켠 뒤 다시 시도해 주세요.');
        }
        [$devices, $sent] = notice_push($subs, ['title' => '[테스트] ' . $title, 'body' => notice_excerpt($body),
            'renotify' => true, 'url' => '#admin/notice', 'tag' => 'notice-test']);
        json_out(['test' => true, 'devices' => $devices, 'sent' => $sent]);
    }

    $at = input()['send_at'] ?? null;
    if ($at !== null && (!is_int($at) || $at <= time() || $at > time() + NOTICE_SCHEDULE_DAYS * 86400)) {
        fail('예약 시간은 지금부터 1년 안으로 정해 주세요.');
    }
    // Sending now is a schedule for this moment, delivered right below.
    $when = date('Y-m-d H:i:s', $at ?? time());
    $label = $link === '' ? '' : $label;
    $id = (int) (input()['id'] ?? 0);
    if ($id > 0) {
        $st = $db->prepare('UPDATE notices SET title = ?, body = ?, link = ?, link_label = ?, sent_by = ?, scheduled_at = ? WHERE id = ? AND scheduled_at IS NOT NULL');
        $st->execute([$title, $body, $link, $label, $u['id'], $when, $id]);
        if ($st->rowCount() === 0) {
            fail('이미 보냈거나 취소한 공지라 수정할 수 없어요.', 409);
        }
    } else {
        // The same message twice within 10 minutes is a double tap, not a second notice.
        $st = $db->prepare(<<<'SQL'
            INSERT INTO notices (title, body, link, link_label, sent_by, created_at, scheduled_at)
            SELECT :title, :body, :link, :label, :by, :now, :when
            WHERE NOT EXISTS (SELECT 1 FROM notices WHERE title = :title AND body = :body AND created_at >= :since)
            SQL);
        $st->execute([':title' => $title, ':body' => $body, ':link' => $link, ':label' => $label, ':by' => $u['id'],
            ':now' => now(), ':when' => $when, ':since' => date('Y-m-d H:i:s', time() - 600)]);
        if ($st->rowCount() === 0) {
            fail('방금 같은 공지를 보냈거나 예약했어요. 아래 목록에서 확인해 주세요.');
        }
        $id = (int) $db->lastInsertId();
    }
    if ($at !== null) {
        json_out(['id' => $id, 'scheduled_at' => $when]);
    }
    [$devices, $sent] = notice_deliver($id) ?? [0, 0];
    json_out(['id' => $id, 'devices' => $devices, 'sent' => $sent, 'new_reports' => count_new_reports((int) $u['id'])]);
}

/** Take a notice out of everyone's inbox, or call off a waiting one. Notifications already shown can't be recalled. */
function route_admin_notice_delete(): void
{
    $u = require_admin();
    $st = db()->prepare('DELETE FROM notices WHERE id = ?');
    $st->execute([(int) (input()['id'] ?? 0)]);
    if ($st->rowCount() === 0) {
        fail('공지를 찾을 수 없습니다.', 404);
    }
    json_out(['ok' => true, 'new_reports' => count_new_reports((int) $u['id'])]);
}

// ---------- 메시지 수신함 ----------

function my_notices(int $uid): array
{
    $st = db()->prepare('SELECT n.id, n.title, n.created_at AS at,
            NOT EXISTS (SELECT 1 FROM notice_reads r WHERE r.notice_id = n.id AND r.user_id = u.id) AS is_new
        FROM notices n JOIN users u ON u.id = ? WHERE ' . NOTICE_FOR_MEMBER . ' ORDER BY n.created_at DESC, n.id DESC LIMIT 200');
    $st->execute([$uid]);
    return array_map(fn ($r) => ['id' => (int) $r['id'], 'is_new' => (bool) $r['is_new']] + $r, $st->fetchAll());
}

/** One notice; opening it marks it read. */
function route_my_notice(): void
{
    $u = require_user();
    $id = (int) ($_GET['id'] ?? 0);
    $st = db()->prepare('SELECT n.id, n.title, n.body, n.link, n.link_label, n.created_at AS at
        FROM notices n JOIN users u ON u.id = ? WHERE n.id = ? AND ' . NOTICE_FOR_MEMBER);
    $st->execute([$u['id'], $id]);
    $n = $st->fetch() ?: fail('공지를 찾을 수 없습니다. 삭제된 공지일 수 있어요.', 404);
    db()->prepare('INSERT OR IGNORE INTO notice_reads (notice_id, user_id, read_at) VALUES (?, ?, ?)')->execute([$id, $u['id'], now()]);
    json_out(['id' => (int) $n['id'], 'new_reports' => count_new_reports((int) $u['id'])] + $n);
}
