<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * 오버레이 공지: a card shown over the app, once to each signed-in member, between two times on the
 * member's own clock ("from 06:00" is 06:00 in Seoul and 06:00 in Berlin). Nothing is mailed or pushed.
 * It comes with `me`, so it shows when the app is opened, signed in to or returned to; being signed in
 * already counts. From its start on it is also kept in 메시지 수신함, picture and all.
 */

const OVERLAY_TITLE_MAX = 60;
const OVERLAY_BODY_MAX = 2000;

/** The one to show this member now (the earliest started first), or null. */
function due_overlay(?array $u): ?array
{
    if ($u === null) {
        return null;
    }
    $st = db()->prepare('SELECT id, title, body, image, link, link_label FROM overlays o
        WHERE starts_at <= :now AND ends_at > :now
            AND NOT EXISTS (SELECT 1 FROM overlay_views v WHERE v.overlay_id = o.id AND v.user_id = :uid)
        ORDER BY starts_at, id LIMIT 1');
    $st->execute([':now' => local_minute(), ':uid' => $u['id']]);
    $o = $st->fetch();
    return $o ? ['id' => (int) $o['id']] + $o : null;
}

/** The visitor's own clock, in the form starts_at and ends_at are kept. */
function local_minute(): string
{
    return (new DateTimeImmutable('now', viewer_timezone()))->format('Y-m-d H:i');
}

/** It is on the member's screen: not again, on any device. */
function route_overlay_seen(): void
{
    $u = require_user();
    db()->prepare('INSERT OR IGNORE INTO overlay_views (overlay_id, user_id, seen_at) SELECT id, ?, ? FROM overlays WHERE id = ?')
        ->execute([$u['id'], now(), (int) (input()['id'] ?? 0)]);
    json_out(['ok' => true]);
}

// ---------- 메시지 수신함 ----------

/**
 * The ones that have started, or just number $id. Whoever joined after one had ended never gets it.
 * `at` is when this member first saw it, as a server timestamp like the other messages'; until then,
 * its start. Newest first by that.
 */
function my_overlays(int $uid, int $id = 0): array
{
    $st = db()->prepare('SELECT created_at FROM users WHERE id = ?');
    $st->execute([$uid]);
    $joined = (new DateTimeImmutable((string) $st->fetchColumn()))->setTimezone(viewer_timezone())->format('Y-m-d H:i');
    $st = db()->prepare('SELECT id, title, body, image, link, link_label, starts_at, seen_at FROM overlays
        LEFT JOIN overlay_views ON overlay_id = id AND user_id = :uid
        WHERE starts_at <= :now AND ends_at > :joined' . ($id ? ' AND id = :id' : '') . '
        ORDER BY starts_at DESC, id DESC LIMIT 200');
    $st->execute([':uid' => $uid, ':now' => local_minute(), ':joined' => $joined] + ($id ? [':id' => $id] : []));
    $server = new DateTimeZone(date_default_timezone_get());
    $rows = array_map(function ($o) use ($server) {
        $at = $o['seen_at'] ?? (new DateTimeImmutable($o['starts_at'], viewer_timezone()))->setTimezone($server)->format('Y-m-d H:i:s');
        unset($o['starts_at'], $o['seen_at']);
        return ['id' => (int) $o['id'], 'at' => $at] + $o;
    }, $st->fetchAll());
    usort($rows, fn ($a, $b) => [$b['at'], $b['id']] <=> [$a['at'], $a['id']]);
    return $rows;
}

/** One of them, whole. Read here, it needn't come up over the app any more. */
function route_my_overlay(): void
{
    $u = require_user();
    $id = max(0, (int) ($_GET['id'] ?? 0));
    if (!$id || !my_overlays((int) $u['id'], $id)) {
        fail('공지를 찾을 수 없습니다. 삭제된 공지일 수 있어요.', 404);
    }
    db()->prepare('INSERT OR IGNORE INTO overlay_views (overlay_id, user_id, seen_at) VALUES (?, ?, ?)')->execute([$id, $u['id'], now()]);
    json_out(my_overlays((int) $u['id'], $id)[0]); // with the time it was first seen, which may be now
}

// ---------- admin ----------

function route_admin_overlays(): void
{
    require_admin();
    $rows = db()->query('SELECT o.id, o.title, o.body, o.image, o.link, o.link_label, o.starts_at, o.ends_at,
            (SELECT COUNT(*) FROM overlay_views v WHERE v.overlay_id = o.id) AS views
        FROM overlays o ORDER BY o.starts_at DESC, o.id DESC LIMIT 100')->fetchAll();
    json_out([
        'members' => (int) db()->query('SELECT COUNT(*) FROM users')->fetchColumn(),
        'now' => local_minute(),
        'overlays' => array_map(fn ($r) => ['id' => (int) $r['id'], 'views' => (int) $r['views']] + $r, $rows),
    ]);
}

/** A wall-clock time from a datetime-local input: "2027-01-03T06:00" → "2027-01-03 06:00". */
function wall_time_in(string $key, string $label): string
{
    $v = str_replace('T', ' ', text_in($key, 16, $label));
    $d = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $v);
    if ($d === false || $d->format('Y-m-d H:i') !== $v) {
        fail("{$label}을 정해 주세요.");
    }
    return $v;
}

/** Add one, or change it (id) at any time: whoever has seen it already won't see it again. */
function route_admin_overlay_save(): void
{
    $u = require_admin();
    $title = text_in('title', OVERLAY_TITLE_MAX, '제목');
    $body = text_in('body', OVERLAY_BODY_MAX, '내용');
    if ($title === '' || $body === '') {
        fail('제목과 내용을 입력해 주세요.');
    }
    $link = notice_link(text_in('link', 500, '버튼 링크'));
    $label = $link === '' ? '' : text_in('link_label', 30, '버튼 이름');
    $image = text_in('image', 100, '그림');
    if ($image !== '' && (!preg_match('~^uploads/\d{4}/\d{2}/[0-9a-f]{20}\.(?:jpg|png|gif|webp)\z~', $image)
        || !is_file(dirname(uploads_root()) . '/' . $image))) {
        fail('그림을 다시 올려 주세요.');
    }
    $from = wall_time_in('starts_at', '시작 시각');
    $to = wall_time_in('ends_at', '종료 시각');
    if ($to <= $from) {
        fail('종료 시각은 시작 시각보다 뒤로 정해 주세요.');
    }
    if ($to <= local_minute()) {
        fail('종료 시각이 이미 지났어요.');
    }
    $db = db();
    $values = [$title, $body, $image, $link, $label, $from, $to];
    $id = (int) (input()['id'] ?? 0);
    if ($id > 0) {
        $st = $db->prepare('UPDATE overlays SET title = ?, body = ?, image = ?, link = ?, link_label = ?, starts_at = ?, ends_at = ? WHERE id = ?');
        $st->execute([...$values, $id]);
        if ($st->rowCount() === 0) {
            fail('공지를 찾을 수 없습니다. 이미 삭제되었을 수 있어요.', 404);
        }
    } else {
        $db->prepare('INSERT INTO overlays (title, body, image, link, link_label, starts_at, ends_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([...$values, $u['id'], now()]);
        $id = (int) $db->lastInsertId();
    }
    json_out(['id' => $id]);
}

function route_admin_overlay_delete(): void
{
    require_admin();
    $st = db()->prepare('DELETE FROM overlays WHERE id = ?');
    $st->execute([(int) (input()['id'] ?? 0)]);
    if ($st->rowCount() === 0) {
        fail('공지를 찾을 수 없습니다. 이미 삭제되었을 수 있어요.', 404);
    }
    json_out(['ok' => true]);
}
