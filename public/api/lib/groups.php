<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- 공동체 (groups) ----------
// Admins make groups (은혜교회, 청년부 …) and say who belongs; a member can be in several.
// A note is shared with no one, with the writer's groups, or with everyone.
//
// notes.is_public holds the level. Group notes are 2, not 1, on purpose: a query that asks
// for is_public = 1 and knows nothing of groups leaves them out instead of leaking them.
// Which groups a note went to is fixed when it is shared (note_groups), so a later change of
// the writer's groups never shows old notes to new people. Readers must be in one of those
// groups now. Admins are no exception: they read a group's notes only as one of its members.

const SHARE_NONE = 0;
const SHARE_ALL = 1;
const SHARE_GROUP = 2;
const SHARE_LEVELS = ['none' => SHARE_NONE, 'all' => SHARE_ALL, 'group' => SHARE_GROUP];

const GROUP_NAME_MAX = 30;

function share_name(int $level): string
{
    return array_search($level, SHARE_LEVELS, true) ?: 'none';
}

/** SQL: may :viewer (0 = not signed in) read note `n` as someone else's shared note? */
const NOTE_VISIBLE_SQL = <<<'SQL'
    (n.is_public = 1 OR (n.is_public = 2 AND EXISTS (
        SELECT 1 FROM note_groups ng JOIN group_members gm ON gm.group_id = ng.group_id
        WHERE ng.note_id = n.id AND gm.user_id = :viewer)))
    SQL;

/** A shared note this member can see (their own included): its writer's id, or null. */
function shared_note_owner(int $noteId, int $viewer): ?int
{
    $st = db()->prepare('SELECT n.user_id FROM notes n WHERE n.id = :id
        AND ((n.user_id = :viewer AND n.is_public <> 0) OR ' . NOTE_VISIBLE_SQL . ')');
    $st->execute([':id' => $noteId, ':viewer' => $viewer]);
    $owner = $st->fetchColumn();
    return $owner === false ? null : (int) $owner;
}

/** The groups a member belongs to. */
function user_groups(int $uid): array
{
    $st = db()->prepare('SELECT g.id, g.name FROM member_groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.name');
    $st->execute([$uid]);
    return array_map(fn ($g) => ['id' => (int) $g['id'], 'name' => $g['name']], $st->fetchAll());
}

/** Names of the groups each of these members is in, by user id. */
function group_names_by_user(array $uids): array
{
    if (!$uids) {
        return [];
    }
    $in = implode(',', array_map('intval', array_unique($uids)));
    $out = [];
    foreach (db()->query("SELECT m.user_id, g.name FROM group_members m JOIN member_groups g ON g.id = m.group_id
        WHERE m.user_id IN ({$in}) ORDER BY g.name")->fetchAll() as $r) {
        $out[(int) $r['user_id']][] = $r['name'];
    }
    return $out;
}

/**
 * Names of the groups each note is shared with, by note id. With $viewer, only the groups
 * that member is in too: which other groups the writer belongs to is not theirs to see.
 */
function note_group_names(array $noteIds, ?int $viewer = null): array
{
    if (!$noteIds) {
        return [];
    }
    $in = implode(',', array_map('intval', $noteIds));
    $mine = $viewer === null ? '' : ' AND EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = g.id AND m.user_id = ' . $viewer . ')';
    $out = [];
    foreach (db()->query("SELECT ng.note_id, g.name FROM note_groups ng JOIN member_groups g ON g.id = ng.group_id
        WHERE ng.note_id IN ({$in}){$mine} ORDER BY g.name")->fetchAll() as $r) {
        $out[(int) $r['note_id']][] = $r['name'];
    }
    return $out;
}

/** Adds `share` ('none' | 'group' | 'all') and `groups` (names) to a member's own notes. */
function with_share(array $notes, array $levels): array
{
    $names = note_group_names(array_keys(array_filter($levels, fn ($l) => $l === SHARE_GROUP)));
    return array_map(fn ($n) => $n + ['share' => share_name($levels[$n['id']]), 'groups' => $names[$n['id']] ?? []], $notes);
}

/** 공유 범위 in effect for a users.share_default value: 공동체 공유 until the member chooses 전체 공유 themselves. */
function share_scope(?string $chosen): string
{
    return $chosen === 'all' ? 'all' : 'group';
}

/** The level asked for in a note request. A page from before groups sends only is_public (shared or not). */
function share_in(array $in, int $uid, int $current): int
{
    if (isset($in['share'])) {
        return is_string($in['share']) && isset(SHARE_LEVELS[$in['share']])
            ? SHARE_LEVELS[$in['share']] : fail('공유 범위가 올바르지 않습니다.');
    }
    if (empty($in['is_public'])) {
        return SHARE_NONE;
    }
    if ($current !== SHARE_NONE) {
        return $current; // editing must not widen a group note
    }
    $st = db()->prepare('SELECT share_default FROM users WHERE id = ?');
    $st->execute([$uid]);
    return SHARE_LEVELS[share_scope($st->fetchColumn() ?: null)];
}

/** Is there a group to share with? Asked before saving. A note already shared with groups keeps them. */
function check_can_share(int $uid, int $level, int $current): void
{
    if ($level === SHARE_GROUP && $current !== SHARE_GROUP && !user_groups($uid)) {
        fail('속한 공동체가 없어 공동체에 공유할 수 없어요. 공동체는 관리자가 지정해요.');
    }
}

/** Fix which groups a note goes to, as its level changes from $current to $level. */
function set_note_groups(int $noteId, int $uid, int $level, int $current): void
{
    if ($level === SHARE_GROUP && $current === SHARE_GROUP) {
        return;
    }
    db()->prepare('DELETE FROM note_groups WHERE note_id = ?')->execute([$noteId]);
    if ($level === SHARE_GROUP) {
        db()->prepare('INSERT INTO note_groups (note_id, group_id) SELECT ?, group_id FROM group_members WHERE user_id = ?')
            ->execute([$noteId, $uid]);
    }
}

// ---------- routes ----------

/** 계정 관리 > 공유 범위: where notes go when the member shares them, their groups or everyone. */
function route_account_share(): void
{
    $u = require_user();
    $level = input()['share_default'] ?? '';
    if (!in_array($level, ['group', 'all'], true)) {
        fail('공유 범위가 올바르지 않습니다.');
    }
    db()->prepare('UPDATE users SET share_default = ? WHERE id = ?')->execute([$level, $u['id']]);
    json_out(['user' => public_user($u)]);
}

function admin_groups_payload(): array
{
    $groups = [];
    foreach (db()->query('SELECT g.id, g.name, (SELECT COUNT(*) FROM note_groups n WHERE n.group_id = g.id) AS notes,
        (SELECT COUNT(*) FROM prayers p WHERE p.group_id = g.id) AS prayers
        FROM member_groups g ORDER BY g.name')->fetchAll() as $g) {
        $groups[(int) $g['id']] = ['id' => (int) $g['id'], 'name' => $g['name'], 'notes' => (int) $g['notes'], 'prayers' => (int) $g['prayers'], 'members' => []];
    }
    foreach (db()->query('SELECT group_id, user_id FROM group_members')->fetchAll() as $m) {
        $groups[(int) $m['group_id']]['members'][] = (int) $m['user_id'];
    }
    $members = db()->query('SELECT id, name, email, is_admin FROM users ORDER BY name, id')->fetchAll();
    return [
        'groups' => array_values($groups),
        'members' => array_map(fn ($m) => ['id' => (int) $m['id'], 'is_admin' => (bool) $m['is_admin']] + $m, $members),
        'name_max' => GROUP_NAME_MAX,
    ];
}

function route_admin_groups(): void
{
    require_admin();
    json_out(admin_groups_payload());
}

function find_group(int $id): array
{
    $st = db()->prepare('SELECT id, name FROM member_groups WHERE id = ?');
    $st->execute([$id]);
    return $st->fetch() ?: fail('공동체를 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
}

/** Create (no id) or rename a group. */
function route_admin_group_save(): void
{
    require_admin();
    $id = (int) (input()['id'] ?? 0);
    $name = preg_replace('/\s+/u', ' ', text_in('name', GROUP_NAME_MAX, '공동체 이름'));
    if ($name === '') {
        fail('공동체 이름을 입력해 주세요.');
    }
    if ($id > 0) {
        find_group($id);
    }
    $st = db()->prepare('SELECT 1 FROM member_groups WHERE name = ? AND id <> ?');
    $st->execute([$name, $id]);
    if ($st->fetchColumn()) {
        fail('같은 이름의 공동체가 이미 있어요.', 409);
    }
    if ($id > 0) {
        db()->prepare('UPDATE member_groups SET name = ? WHERE id = ?')->execute([$name, $id]);
    } else {
        db()->prepare('INSERT INTO member_groups (name, created_at) VALUES (?, ?)')->execute([$name, now()]);
        $id = (int) db()->lastInsertId();
    }
    json_out(['id' => $id] + admin_groups_payload());
}

/**
 * Delete a group, and its 기도제목 board with it. Notes shared with it alone go back to 나만 보기; none is deleted. A member who
 * chose 공동체 공유 and has no group left can't share until they choose 전체 공유 themselves.
 */
function route_admin_group_delete(): void
{
    require_admin();
    $id = (int) find_group((int) (input()['id'] ?? 0))['id'];
    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $db->prepare('DELETE FROM member_groups WHERE id = ?')->execute([$id]); // members, note_groups and prayers cascade
        $db->exec('UPDATE notes SET is_public = 0 WHERE is_public = 2 AND NOT EXISTS (SELECT 1 FROM note_groups g WHERE g.note_id = notes.id)');
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        $db->exec('ROLLBACK');
        throw $e;
    }
    json_out(admin_groups_payload());
}

/** Put a member in a group, or take them out. */
function route_admin_group_member(): void
{
    require_admin();
    $gid = (int) find_group((int) (input()['group_id'] ?? 0))['id'];
    $uid = (int) (input()['user_id'] ?? 0);
    $st = db()->prepare('SELECT 1 FROM users WHERE id = ?');
    $st->execute([$uid]);
    if (!$st->fetchColumn()) {
        fail('회원을 찾을 수 없습니다.', 404);
    }
    if (!empty(input()['on'])) {
        db()->prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, added_at) VALUES (?, ?, ?)')->execute([$gid, $uid, now()]);
    } else {
        db()->prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?')->execute([$gid, $uid]);
    }
    json_out(admin_groups_payload());
}
