<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- 성경 지식 (Bible knowledge) ----------
// A small blog per book, numbered in canonical order (1 = 창세기 … 66 = 요한계시록):
// any number of Markdown posts, newest first. Book names live in the client; the
// server only checks the number. Admins write; any signed-in member can read.

const KNOWLEDGE_TITLE_MAX = 120;
const KNOWLEDGE_CONTENT_MAX = 50000;
/** A post this new, not opened yet, puts NEW on the 성경 지식 tab (for books being read). */
const KNOWLEDGE_NEW_DAYS = 3;
/** "The books being read": books of the 오늘 QTs released, and of the 권별 QTs the member finished, in this many days (today included). */
const KNOWLEDGE_NEW_QT_DAYS = 7;

function book_param(mixed $v): int
{
    $n = is_int($v) ? $v : (is_string($v) && ctype_digit($v) ? (int) $v : 0);
    if ($n < 1 || $n > 66) {
        fail('성경 권이 올바르지 않습니다.');
    }
    return $n;
}

function post_id_param(mixed $v): int
{
    $n = is_int($v) ? $v : (is_string($v) && ctype_digit($v) ? (int) $v : 0);
    if ($n < 1) {
        fail('글이 올바르지 않습니다.');
    }
    return $n;
}

function find_post(int $id): ?array
{
    $st = db()->prepare('SELECT id, book, title, content, created_at, updated_at FROM bible_knowledge_posts WHERE id = ?');
    $st->execute([$id]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return null;
    }
    $row['id'] = (int) $row['id'];
    $row['book'] = (int) $row['book'];
    return $row;
}

/**
 * Books that have posts: how many, the newest post's title and date, `unread` (posts this
 * member hasn't opened) and `fresh` (one of those is under KNOWLEDGE_NEW_DAYS old: the
 * 성경 지식 tab and the chip on a reading show NEW for it when the book is being read).
 * `recent_refs` are the references of the recent 오늘 QTs and of the 권별 QTs this member
 * finished recently: the client parses them into books.
 */
function route_knowledge_list(): void
{
    $u = require_user();
    $st = db()->prepare(<<<'SQL'
        SELECT k.book, k.title AS latest_title, k.created_at AS latest_at, k.count,
            (SELECT COUNT(*) FROM bible_knowledge_posts p WHERE p.book = k.book
                AND NOT EXISTS (SELECT 1 FROM kb_post_reads r WHERE r.user_id = :uid AND r.post_id = p.id)) AS unread,
            EXISTS (SELECT 1 FROM bible_knowledge_posts p WHERE p.book = k.book AND p.created_at >= :fresh
                AND NOT EXISTS (SELECT 1 FROM kb_post_reads r WHERE r.user_id = :uid AND r.post_id = p.id)) AS fresh
        FROM (
            SELECT book, title, created_at,
                COUNT(*) OVER (PARTITION BY book) AS count,
                ROW_NUMBER() OVER (PARTITION BY book ORDER BY created_at DESC, id DESC) AS rn
            FROM bible_knowledge_posts
        ) k
        WHERE k.rn = 1
        ORDER BY k.book
        SQL);
    $st->execute([
        ':fresh' => date('Y-m-d H:i:s', time() - KNOWLEDGE_NEW_DAYS * 86400),
        ':uid' => (int) $u['id'],
    ]);
    $rows = $st->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        $r['book'] = (int) $r['book'];
        $r['count'] = (int) $r['count'];
        $r['unread'] = (int) $r['unread'];
        $r['fresh'] = (bool) $r['fresh'];
    }
    unset($r);
    $st = db()->prepare(<<<'SQL'
        SELECT reference FROM qt_days WHERE reference <> '' AND (date BETWEEN :from AND :today
            OR date IN (SELECT date FROM plan_checks WHERE user_id = :uid AND done_at >= :from))
        SQL);
    $st->execute([
        ':from' => date('Y-m-d', strtotime(today() . ' -' . (KNOWLEDGE_NEW_QT_DAYS - 1) . ' days')),
        ':today' => today(),
        ':uid' => (int) $u['id'],
    ]);
    json_out(['books' => $rows, 'recent_refs' => $st->fetchAll(PDO::FETCH_COLUMN)]);
}

function kb_mark_read(int $uid, int $postId): void
{
    db()->prepare('INSERT OR IGNORE INTO kb_post_reads (user_id, post_id, read_at) VALUES (?, ?, ?)')
        ->execute([$uid, $postId, now()]);
}

/**
 * A book's post list (titles, dates, `unread` for this member) plus one full post: ?post=ID,
 * or the newest. Opening a post marks it read; `book` is the book's list entry afterwards.
 */
function route_knowledge_book(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $book = book_param($_GET['book'] ?? null);
    $st = db()->prepare(<<<'SQL'
        SELECT p.id, p.title, p.created_at, p.updated_at,
            NOT EXISTS (SELECT 1 FROM kb_post_reads r WHERE r.user_id = ? AND r.post_id = p.id) AS unread
        FROM bible_knowledge_posts p WHERE p.book = ? ORDER BY p.created_at DESC, p.id DESC
        SQL);
    $st->execute([$uid, $book]);
    $posts = array_map(fn ($p) => ['id' => (int) $p['id'], 'unread' => (bool) $p['unread']] + $p, $st->fetchAll(PDO::FETCH_ASSOC));
    $post = null;
    if (isset($_GET['post'])) {
        $post = find_post(post_id_param($_GET['post']));
        if ($post === null || $post['book'] !== $book) {
            fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
        }
    } elseif ($posts) {
        $post = find_post($posts[0]['id']);
    }
    if ($post !== null) {
        kb_mark_read($uid, $post['id']);
        $post += kb_likes($uid, $post['id']);
        foreach ($posts as &$p) {
            if ($p['id'] === $post['id']) {
                $p['unread'] = false;
            }
        }
        unset($p);
    }
    $fresh = date('Y-m-d H:i:s', time() - KNOWLEDGE_NEW_DAYS * 86400);
    $unread = array_filter($posts, fn ($p) => $p['unread']);
    json_out([
        'posts' => $posts,
        'post' => $post,
        'book' => [
            'unread' => count($unread),
            'fresh' => (bool) array_filter($unread, fn ($p) => $p['created_at'] >= $fresh),
        ],
    ]);
}

/** Hearts on a post (admins' included) and whether this member gave one. */
function kb_likes(int $uid, int $postId): array
{
    $st = db()->prepare('SELECT COUNT(*), COALESCE(SUM(user_id = ?), 0) FROM kb_post_likes WHERE post_id = ?');
    $st->execute([$uid, $postId]);
    [$count, $mine] = array_map('intval', $st->fetch(PDO::FETCH_NUM));
    return ['like_count' => $count, 'liked' => $mine > 0];
}

/**
 * Heart (or un-heart) a post, by the rules of route_note_like: a member gives one, an admin
 * adds one more with every tap. The admin statistics count members' hearts only.
 */
function route_knowledge_like(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $id = post_id_param(input()['id'] ?? null);
    if (find_post($id) === null) {
        fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
    }
    if (empty(input()['liked'])) {
        db()->prepare('DELETE FROM kb_post_likes WHERE post_id = ? AND user_id = ?')->execute([$id, $uid]);
    } elseif (!empty($u['is_admin'])) {
        db()->prepare('INSERT INTO kb_post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)')->execute([$id, $uid, now()]);
    } else {
        db()->prepare('INSERT INTO kb_post_likes (post_id, user_id, created_at) SELECT ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM kb_post_likes WHERE post_id = ? AND user_id = ?)')
            ->execute([$id, $uid, now(), $id, $uid]);
    }
    json_out(['id' => $id] + kb_likes($uid, $id));
}

/** Create (no id) or update a post. Editing keeps the original date. */
function route_knowledge_save(): void
{
    $admin = require_admin();
    $book = book_param(input()['book'] ?? null);
    $title = str_replace("\n", ' ', text_in('title', KNOWLEDGE_TITLE_MAX, '제목'));
    $content = text_in('content', KNOWLEDGE_CONTENT_MAX, '내용');
    if ($title === '') {
        fail('제목을 입력해 주세요.');
    }
    if ($content === '') {
        fail('내용을 입력해 주세요.');
    }
    $id = input()['id'] ?? null;
    if ($id === null || $id === '' || $id === 0) {
        db()->prepare(<<<'SQL'
            INSERT INTO bible_knowledge_posts (book, title, content, created_at, updated_at, created_by)
            VALUES (?, ?, ?, ?, ?, ?)
            SQL)->execute([$book, $title, $content, now(), now(), (int) $admin['id']]);
        $id = (int) db()->lastInsertId();
        kb_mark_read((int) $admin['id'], $id); // the writer has read it
    } else {
        $id = post_id_param($id);
        $old = find_post($id);
        if ($old === null || $old['book'] !== $book) {
            fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
        }
        db()->prepare('UPDATE bible_knowledge_posts SET title = ?, content = ?, updated_at = ? WHERE id = ?')
            ->execute([$title, $content, now(), $id]);
    }
    json_out(['post' => find_post($id)]);
}

function route_knowledge_delete(): void
{
    require_admin();
    $id = post_id_param(input()['id'] ?? null);
    db()->prepare('DELETE FROM bible_knowledge_posts WHERE id = ?')->execute([$id]);
    json_out(['ok' => true]);
}
