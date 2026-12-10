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

/** Books that have posts: how many, and the newest post's title and date. */
function route_knowledge_list(): void
{
    require_user();
    $rows = db()->query(<<<'SQL'
        SELECT book, title AS latest_title, created_at AS latest_at, count
        FROM (
            SELECT book, title, created_at,
                COUNT(*) OVER (PARTITION BY book) AS count,
                ROW_NUMBER() OVER (PARTITION BY book ORDER BY created_at DESC, id DESC) AS rn
            FROM bible_knowledge_posts
        )
        WHERE rn = 1
        ORDER BY book
        SQL)->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        $r['book'] = (int) $r['book'];
        $r['count'] = (int) $r['count'];
    }
    json_out(['books' => $rows]);
}

/** A book's post list (titles and dates) plus one full post: ?post=ID, or the newest. */
function route_knowledge_book(): void
{
    require_user();
    $book = book_param($_GET['book'] ?? null);
    $st = db()->prepare('SELECT id, title, created_at, updated_at FROM bible_knowledge_posts WHERE book = ? ORDER BY created_at DESC, id DESC');
    $st->execute([$book]);
    $posts = array_map(fn ($p) => ['id' => (int) $p['id']] + $p, $st->fetchAll(PDO::FETCH_ASSOC));
    $post = null;
    if (isset($_GET['post'])) {
        $post = find_post(post_id_param($_GET['post']));
        if ($post === null || $post['book'] !== $book) {
            fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
        }
    } elseif ($posts) {
        $post = find_post($posts[0]['id']);
    }
    json_out(['posts' => $posts, 'post' => $post]);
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
