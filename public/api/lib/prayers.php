<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- 공동체 기도제목 (a prayer board per group) ----------
// Only people in the group now can read, write, heart or comment; an admin is no exception.
// A member who leaves takes their own prayers out of sight (they return if the member does).

const PRAYER_PAGE = 20;
const PRAYER_ARRANGE_MAX = 500; // cards an admin can put in order at once
/** SQL: where prayer `p` stands on its board, higher first (see migrate_v38). */
const PRAYER_PLACE_SQL = 'COALESCE(p.place, p.id)';

/** SQL: prayer `p` is on a board :viewer belongs to, and its writer still belongs there too. */
const PRAYER_VISIBLE_SQL = <<<'SQL'
    EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = p.group_id AND m.user_id = :viewer)
    AND EXISTS (SELECT 1 FROM group_members w WHERE w.group_id = p.group_id AND w.user_id = p.user_id)
    SQL;

/** The group, if this member is in it. Whether other groups exist is not said. */
function my_group(int $gid, int $uid): array
{
    foreach (user_groups($uid) as $g) {
        if ($g['id'] === $gid) {
            return $g;
        }
    }
    fail('볼 수 없는 공동체예요. 소속이 바뀌었다면 관리자에게 문의해 주세요.', 404);
}

/** A prayer this member can see, as a raw row. */
function visible_prayer(int $id, int $uid): array
{
    $st = db()->prepare('SELECT p.* FROM prayers p WHERE p.id = :id AND ' . PRAYER_VISIBLE_SQL);
    $st->execute([':id' => $id, ':viewer' => $uid]);
    return $st->fetch() ?: fail('기도제목을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
}

/** Prayers for the viewer, in the board's order: newest first unless an admin arranged them. $where is fixed SQL; its values go in $args. */
function prayer_rows(array $u, string $where, array $args, int $limit): array
{
    $uid = (int) $u['id'];
    $st = db()->prepare('SELECT p.*, u.name AS author,
            (SELECT COUNT(*) FROM prayer_likes l WHERE l.prayer_id = p.id) AS like_count,
            EXISTS (SELECT 1 FROM prayer_likes l WHERE l.prayer_id = p.id AND l.user_id = :viewer) AS liked
        FROM prayers p JOIN users u ON u.id = p.user_id
        WHERE ' . PRAYER_VISIBLE_SQL . " AND {$where} ORDER BY " . PRAYER_PLACE_SQL . " DESC LIMIT {$limit}");
    $st->execute([':viewer' => $uid] + $args);
    $rows = $st->fetchAll();
    $comments = prayer_comments(array_column($rows, 'id'), $u);
    return array_map(fn ($p) => [
        'id' => (int) $p['id'],
        'group_id' => (int) $p['group_id'],
        'place' => (int) ($p['place'] ?? $p['id']),
        'author' => $p['author'],
        'body' => $p['body'],
        'answered_at' => $p['answered_at'],
        'created_at' => $p['created_at'],
        'edited' => $p['updated_at'] !== $p['created_at'],
        'mine' => (int) $p['user_id'] === $uid,
        'can_delete' => (int) $p['user_id'] === $uid || !empty($u['is_admin']),
        'like_count' => (int) $p['like_count'],
        'liked' => (bool) $p['liked'],
        'comments' => $comments[(int) $p['id']] ?? [],
    ], $rows);
}

/** Comments by prayer id, oldest first, in the same shape as note_comments(). */
function prayer_comments(array $ids, array $u): array
{
    if (!$ids) {
        return [];
    }
    $uid = (int) $u['id'];
    $in = implode(',', array_map('intval', $ids));
    $out = [];
    foreach (db()->query("SELECT c.id, c.prayer_id, c.user_id, c.body, c.created_at, u.name AS author, p.user_id AS writer
        FROM prayer_comments c JOIN users u ON u.id = c.user_id JOIN prayers p ON p.id = c.prayer_id
        WHERE c.prayer_id IN ({$in}) ORDER BY c.id")->fetchAll() as $c) {
        $mine = (int) $c['user_id'] === $uid;
        $out[(int) $c['prayer_id']][] = [
            'id' => (int) $c['id'],
            'body' => $c['body'],
            'author' => $c['author'],
            'created_at' => $c['created_at'],
            'by_author' => $c['user_id'] === $c['writer'],
            'mine' => $mine,
            'can_delete' => $mine || (int) $c['writer'] === $uid || !empty($u['is_admin']),
        ];
    }
    return $out;
}

function prayer_counts(int $gid, int $uid): array
{
    $st = db()->prepare('SELECT COUNT(*) AS total, COUNT(p.answered_at) AS answered FROM prayers p WHERE p.group_id = :gid AND ' . PRAYER_VISIBLE_SQL);
    $st->execute([':gid' => $gid, ':viewer' => $uid]);
    $c = $st->fetch();
    return ['all' => (int) $c['total'], 'open' => (int) $c['total'] - (int) $c['answered'], 'answered' => (int) $c['answered']];
}

/** One prayer as it is now, with the board's counts: the answer to every change. */
function prayer_out(int $id, int $gid, array $u): never
{
    json_out(['prayer' => prayer_rows($u, 'p.id = :id', [':id' => $id], 1)[0] ?? null, 'counts' => prayer_counts($gid, (int) $u['id'])]);
}

/**
 * The groups whose board has a prayer by someone else that this member hasn't seen: NEW in 내 기록.
 * Before their first visit to a board, only prayers written since they joined count.
 */
function new_prayer_groups(int $uid): array
{
    $st = db()->prepare('SELECT DISTINCT p.group_id FROM prayers p
        JOIN group_members g ON g.group_id = p.group_id AND g.user_id = :viewer
        LEFT JOIN prayer_reads r ON r.group_id = p.group_id AND r.user_id = :viewer
        WHERE p.user_id <> :viewer AND CASE WHEN r.seen_id IS NULL THEN p.created_at >= g.added_at ELSE p.id > r.seen_id END
            AND ' . PRAYER_VISIBLE_SQL . ' ORDER BY p.group_id');
    $st->execute([':viewer' => $uid]);
    return array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN));
}

function mark_prayers_seen(int $gid, int $uid, int $newest): void
{
    db()->prepare('INSERT INTO prayer_reads (user_id, group_id, seen_id) VALUES (?, ?, ?)
        ON CONFLICT (user_id, group_id) DO UPDATE SET seen_id = MAX(seen_id, excluded.seen_id)')->execute([$uid, $gid, $newest]);
}

// ---------- routes ----------

function route_prayers(): void
{
    $u = require_user();
    $group = my_group((int) ($_GET['group_id'] ?? 0), (int) $u['id']);
    $where = 'p.group_id = :gid';
    $args = [':gid' => $group['id']];
    $where .= ['open' => ' AND p.answered_at IS NULL', 'answered' => ' AND p.answered_at IS NOT NULL'][(string) ($_GET['filter'] ?? '')] ?? '';
    $before = (int) ($_GET['before'] ?? 0); // the place of the last card shown
    $st = db()->prepare('SELECT COALESCE(MAX(p.id), 0) FROM prayers p WHERE ' . PRAYER_VISIBLE_SQL . " AND {$where}");
    $st->execute([':viewer' => (int) $u['id']] + $args);
    $newest = (int) $st->fetchColumn();
    if ($before > 0) {
        $where .= ' AND ' . PRAYER_PLACE_SQL . ' < CAST(:before AS INTEGER)'; // bound as text, and COALESCE has no affinity to convert it
        $args[':before'] = $before;
    }
    $page = !empty($_GET['all']) && $u['is_admin'] ? PRAYER_ARRANGE_MAX : PRAYER_PAGE; // all: for 카드 배치
    $rows = prayer_rows($u, $where, $args, $page + 1);
    // The top of the list was shown (응답됨 alone leaves out new prayers): the board is no longer NEW.
    if ($before <= 0 && ($_GET['filter'] ?? '') !== 'answered') {
        mark_prayers_seen($group['id'], (int) $u['id'], $newest);
    }
    json_out([
        'group' => $group,
        'prayers' => array_slice($rows, 0, $page),
        'has_more' => count($rows) > $page,
        'new_prayers' => new_prayer_groups((int) $u['id']),
        'counts' => prayer_counts($group['id'], (int) $u['id']),
        'music_url' => prayer_music_url(),
    ]);
}

/** Write a prayer (group_id) or change one's own (id). */
function route_prayer_save(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $body = text_in('body', NOTE_MAX, '기도제목');
    if ($body === '') {
        fail('기도제목을 입력해 주세요.');
    }
    $id = (int) (input()['id'] ?? 0);
    if ($id > 0) {
        $p = my_prayer($id, $uid);
        if ($p['body'] !== $body) {
            db()->prepare('UPDATE prayers SET body = ?, updated_at = ? WHERE id = ?')->execute([$body, now(), $id]);
        }
        prayer_out($id, (int) $p['group_id'], $u);
    }
    $group = my_group((int) (input()['group_id'] ?? 0), $uid);
    rate_limit('prayer', 'u' . $uid, 20, 600, '기도제목을 너무 많이 올렸어요. 잠시 후 다시 시도해 주세요.');
    $t = now();
    db()->prepare('INSERT INTO prayers (group_id, user_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')->execute([$group['id'], $uid, $body, $t, $t]);
    $id = (int) db()->lastInsertId();
    push_prayer_posted($group, $u);
    prayer_out($id, $group['id'], $u);
}

function my_prayer(int $id, int $uid): array
{
    $p = visible_prayer($id, $uid);
    if ((int) $p['user_id'] !== $uid) {
        fail('내가 쓴 기도제목만 바꿀 수 있어요.', 403);
    }
    return $p;
}

/**
 * 카드 배치 (an admin in the group): `ids`, top first, is the order every member sees. The cards trade the
 * places they hold among themselves; any not named (written or hidden meanwhile) stay where they are.
 */
function route_prayer_arrange(): void
{
    $u = require_admin();
    $group = my_group((int) (input()['group_id'] ?? 0), (int) $u['id']);
    $ids = input()['ids'] ?? null;
    if (!is_array($ids) || !$ids || count($ids) > PRAYER_ARRANGE_MAX || array_filter($ids, fn ($id) => !is_int($id))) {
        fail('카드 순서가 올바르지 않습니다.');
    }
    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $st = $db->prepare('SELECT p.id, ' . PRAYER_PLACE_SQL . ' FROM prayers p WHERE p.group_id = ?');
        $st->execute([$group['id']]);
        $held = $st->fetchAll(PDO::FETCH_KEY_PAIR);
        $ids = array_values(array_filter(array_unique($ids), fn ($id) => isset($held[$id]))); // some may be deleted by now
        $places = array_map(fn ($id) => (int) $held[$id], $ids);
        rsort($places);
        $set = $db->prepare('UPDATE prayers SET place = ? WHERE id = ?');
        foreach ($ids as $i => $id) {
            $set->execute([$places[$i], $id]);
        }
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->exec('ROLLBACK');
        }
        throw $e;
    }
    json_out(['arranged' => count($ids)]);
}

/** The writer says the prayer was answered, or puts it back to 기도 중. */
function route_prayer_answered(): void
{
    $u = require_user();
    $p = my_prayer((int) (input()['id'] ?? 0), (int) $u['id']);
    $answered = !empty(input()['answered']);
    if ($answered !== ($p['answered_at'] !== null)) {
        db()->prepare('UPDATE prayers SET answered_at = ? WHERE id = ?')->execute([$answered ? now() : null, $p['id']]);
    }
    prayer_out((int) $p['id'], (int) $p['group_id'], $u);
}

/** The writer, or an admin who is in the group, removes a prayer with its hearts and comments. */
function route_prayer_delete(): void
{
    $u = require_user();
    $p = visible_prayer((int) (input()['id'] ?? 0), (int) $u['id']);
    if ((int) $p['user_id'] !== (int) $u['id'] && empty($u['is_admin'])) {
        fail('이 기도제목을 삭제할 수 없어요.', 403);
    }
    db()->prepare('DELETE FROM prayers WHERE id = ?')->execute([$p['id']]);
    json_out(['counts' => prayer_counts((int) $p['group_id'], (int) $u['id'])]);
}

/** Hearts work as on shared notes: one per member, one more with every tap for an admin. */
function route_prayer_like(): void
{
    $u = require_user();
    $p = visible_prayer((int) (input()['id'] ?? 0), (int) $u['id']);
    $id = (int) $p['id'];
    if ((int) $p['user_id'] === (int) $u['id']) {
        fail('내 기도제목에는 하트를 누를 수 없어요.');
    }
    if (!empty(input()['liked'])) {
        $ins = db()->prepare('INSERT INTO prayer_likes (prayer_id, user_id, created_at) SELECT :p, :u, :t
            WHERE :admin = 1 OR NOT EXISTS (SELECT 1 FROM prayer_likes WHERE prayer_id = :p AND user_id = :u)');
        $ins->bindValue(':p', $id, PDO::PARAM_INT);
        $ins->bindValue(':u', (int) $u['id'], PDO::PARAM_INT);
        $ins->bindValue(':t', now());
        $ins->bindValue(':admin', empty($u['is_admin']) ? 0 : 1, PDO::PARAM_INT);
        $ins->execute();
    } else {
        db()->prepare('DELETE FROM prayer_likes WHERE prayer_id = ? AND user_id = ?')->execute([$id, $u['id']]);
    }
    $now = prayer_rows($u, 'p.id = :id', [':id' => $id], 1)[0];
    json_out(['id' => $id, 'like_count' => $now['like_count'], 'liked' => $now['liked']]);
}

function route_prayer_comment_save(): void
{
    $u = require_user();
    rate_limit('comment', 'u' . $u['id'], 30, 600, '댓글을 너무 많이 달았어요. 잠시 후 다시 시도해 주세요.');
    $p = visible_prayer((int) (input()['id'] ?? 0), (int) $u['id']);
    $body = text_in('body', COMMENT_MAX, '댓글');
    if ($body === '') {
        fail('댓글 내용을 입력해 주세요.');
    }
    db()->prepare('INSERT INTO prayer_comments (prayer_id, user_id, body, created_at) VALUES (?, ?, ?, ?)')->execute([$p['id'], $u['id'], $body, now()]);
    push_prayer_commented($p, $u);
    json_out(['id' => (int) $p['id'], 'comments' => prayer_comments([$p['id']], $u)[(int) $p['id']] ?? []]);
}

/** The commenter, the prayer's writer or an admin (all in the group) removes a comment. */
function route_prayer_comment_delete(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $st = db()->prepare('SELECT id, prayer_id, user_id FROM prayer_comments WHERE id = ?');
    $st->execute([(int) (input()['id'] ?? 0)]);
    $c = $st->fetch() ?: fail('댓글을 찾을 수 없습니다. 이미 삭제되었을 수 있어요.', 404);
    $p = visible_prayer((int) $c['prayer_id'], $uid);
    if ((int) $c['user_id'] !== $uid && (int) $p['user_id'] !== $uid && empty($u['is_admin'])) {
        fail('이 댓글을 삭제할 수 없어요.', 403);
    }
    db()->prepare('DELETE FROM prayer_comments WHERE id = ?')->execute([$c['id']]);
    json_out(['id' => (int) $p['id'], 'comments' => prayer_comments([$p['id']], $u)[(int) $p['id']] ?? []]);
}

// Notifications never quote what was prayed or said: a phone shows them on its lock screen.

/** A new prayer: tell everyone else in the group (it reaches those who turned notifications on). */
function push_prayer_posted(array $group, array $from): void
{
    $st = db()->prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id <> ?');
    $st->execute([$group['id'], $from['id']]);
    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $uid) {
        push_notify((int) $uid, [
            'title' => "{$group['name']} 기도 방에 새 기도제목이 올라왔어요 🙏",
            'body' => "{$from['name']}님의 기도제목을 보고 함께 기도해 주세요.",
            'url' => '#me/prayers/' . $group['id'],
            'tag' => 'prayer-group-' . $group['id'],
            'renotify' => true,
        ]);
    }
}

/** A comment: tell the prayer's writer. Hearts are not announced. */
function push_prayer_commented(array $p, array $from): void
{
    if ((int) $p['user_id'] === (int) $from['id']) {
        return;
    }
    push_notify((int) $p['user_id'], [
        'title' => "{$from['name']}님이 댓글을 남겼어요 💬",
        'body' => '공동체에 올린 나의 기도제목을 확인해 보세요.',
        'url' => '#me/prayers/' . (int) $p['group_id'],
        'tag' => 'prayer-comments',
        'renotify' => true,
    ]);
}
