<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * 공지: a Markdown message from an admin to every member. It is kept in each member's
 * 내 기록 > 메시지 수신함 (rendered there), and devices with notifications on get a push with
 * the title and a plain-text excerpt — notifications can't show formatting.
 */

const NOTICE_TITLE_MAX = 60;
const NOTICE_BODY_MAX = 5000;
const NOTICE_PUSH_CHUNK = 50;

/** A notice is for whoever was a member when it was sent (n = notices, u = users). */
const NOTICE_FOR_MEMBER = 'n.created_at >= u.created_at';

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

// ---------- admin ----------

function route_admin_notices(): void
{
    require_admin();
    $one = fn (string $sql) => (int) db()->query($sql)->fetchColumn();
    $rows = db()->query('SELECT n.id, n.title, n.body, n.link, n.link_label, n.created_at, n.devices, n.delivered,
            (SELECT COUNT(*) FROM users u WHERE ' . NOTICE_FOR_MEMBER . ') AS members,
            (SELECT COUNT(*) FROM notice_reads r WHERE r.notice_id = n.id) AS reads
        FROM notices n ORDER BY n.id DESC LIMIT 100')->fetchAll();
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

/** Send to everyone; with test: only a notification to the admin's own devices, nothing kept. */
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
    $msg = ['title' => $title, 'body' => notice_excerpt($body), 'renotify' => true];

    if (!empty(input()['test'])) {
        $st = $db->prepare('SELECT id, user_id, endpoint, p256dh, auth FROM push_subs WHERE user_id = ?');
        $st->execute([$u['id']]);
        $subs = $st->fetchAll();
        if (!$subs) {
            fail('이 계정에 알림을 켠 기기가 없어요. 휴대폰에서 계정 관리 > 알림을 켠 뒤 다시 시도해 주세요.');
        }
        [$devices, $sent] = notice_push($subs, ['title' => '[테스트] ' . $title, 'url' => '#admin/notice', 'tag' => 'notice-test'] + $msg);
        json_out(['test' => true, 'devices' => $devices, 'sent' => $sent]);
    }

    // The same message twice within 10 minutes is a double tap, not a second notice.
    $st = $db->prepare(<<<'SQL'
        INSERT INTO notices (title, body, link, link_label, sent_by, created_at)
        SELECT :title, :body, :link, :label, :by, :now
        WHERE NOT EXISTS (SELECT 1 FROM notices WHERE title = :title AND body = :body AND created_at >= :since)
        SQL);
    $st->execute([':title' => $title, ':body' => $body, ':link' => $link, ':label' => $link === '' ? '' : $label,
        ':by' => $u['id'], ':now' => now(), ':since' => date('Y-m-d H:i:s', time() - 600)]);
    if ($st->rowCount() === 0) {
        fail('방금 같은 공지를 보냈어요. 아래 보낸 공지에서 확인해 주세요.');
    }
    $id = (int) $db->lastInsertId();
    // Finish even if the admin closes the page while notifications are going out.
    ignore_user_abort(true);
    set_time_limit(120);
    $subs = $db->query('SELECT id, user_id, endpoint, p256dh, auth FROM push_subs ORDER BY id')->fetchAll();
    [$devices, $sent] = notice_push($subs, $msg + ['url' => "#me/inbox/n{$id}", 'tag' => "notice-{$id}"]);
    $db->prepare('UPDATE notices SET devices = ?, delivered = ? WHERE id = ?')->execute([$devices, $sent, $id]);
    json_out(['id' => $id, 'devices' => $devices, 'sent' => $sent, 'new_reports' => count_new_reports((int) $u['id'])]);
}

/** Take a notice out of everyone's inbox. Notifications already shown can't be recalled. */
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
        FROM notices n JOIN users u ON u.id = ? WHERE ' . NOTICE_FOR_MEMBER . ' ORDER BY n.id DESC LIMIT 200');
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
