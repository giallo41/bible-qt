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
/** A new post shows as NEW for this long, until the member opens its book. */
const KNOWLEDGE_NEW_DAYS = 3;
/** "The books being read in 오늘 QT": books of the QTs released in this many days (today included). */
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
 * Books that have posts: how many, the newest post's title and date, and `unread`
 * (the newest post is under KNOWLEDGE_NEW_DAYS old and was written after this member
 * last opened the book). `recent_refs` are the references of the recent 오늘 QTs: the
 * client parses them into books and shows NEW only for those.
 */
function route_knowledge_list(): void
{
    $u = require_user();
    $st = db()->prepare(<<<'SQL'
        SELECT k.book, k.title AS latest_title, k.created_at AS latest_at, k.count,
            CASE WHEN k.created_at >= :fresh AND (r.read_at IS NULL OR k.created_at > r.read_at) THEN 1 ELSE 0 END AS unread
        FROM (
            SELECT book, title, created_at,
                COUNT(*) OVER (PARTITION BY book) AS count,
                ROW_NUMBER() OVER (PARTITION BY book ORDER BY created_at DESC, id DESC) AS rn
            FROM bible_knowledge_posts
        ) k
        LEFT JOIN kb_book_reads r ON r.user_id = :uid AND r.book = k.book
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
        $r['unread'] = (bool) $r['unread'];
    }
    unset($r);
    $st = db()->prepare("SELECT reference FROM qt_days WHERE date BETWEEN ? AND ? AND reference <> ''");
    $st->execute([date('Y-m-d', strtotime(today() . ' -' . (KNOWLEDGE_NEW_QT_DAYS - 1) . ' days')), today()]);
    json_out(['books' => $rows, 'recent_refs' => $st->fetchAll(PDO::FETCH_COLUMN)]);
}

/** A book's post list (titles and dates) plus one full post: ?post=ID, or the newest. */
function route_knowledge_book(): void
{
    $u = require_user();
    $book = book_param($_GET['book'] ?? null);
    $st = db()->prepare('SELECT id, title, created_at, updated_at FROM bible_knowledge_posts WHERE book = ? ORDER BY created_at DESC, id DESC');
    $st->execute([$book]);
    $posts = array_map(fn ($p) => ['id' => (int) $p['id']] + $p, $st->fetchAll(PDO::FETCH_ASSOC));
    if ($posts) {
        // Opening the book clears its NEW mark for this member.
        db()->prepare(<<<'SQL'
            INSERT INTO kb_book_reads (user_id, book, read_at) VALUES (?, ?, ?)
            ON CONFLICT (user_id, book) DO UPDATE SET read_at = excluded.read_at
            SQL)->execute([(int) $u['id'], $book, now()]);
    }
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
