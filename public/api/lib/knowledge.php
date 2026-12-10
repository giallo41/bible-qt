<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- 성경 지식 (Bible knowledge) ----------
// One Markdown article per book, numbered in canonical order (1 = 창세기 … 66 = 요한계시록).
// Book names live in the client; the server only checks the number.
// Admins write; any signed-in member can read. Visitors who aren't signed in get 401.

const KNOWLEDGE_SUMMARY_MAX = 120;
const KNOWLEDGE_CONTENT_MAX = 50000;

function book_param(mixed $v): int
{
    $n = is_int($v) ? $v : (is_string($v) && ctype_digit($v) ? (int) $v : 0);
    if ($n < 1 || $n > 66) {
        fail('성경 권이 올바르지 않습니다.');
    }
    return $n;
}

function find_knowledge(int $book): ?array
{
    $st = db()->prepare('SELECT book, summary, content, updated_at FROM bible_knowledge WHERE book = ?');
    $st->execute([$book]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return null;
    }
    $row['book'] = (int) $row['book'];
    return $row;
}

/** Every book that has an article: number, one-line summary and last update (no bodies). */
function route_knowledge_list(): void
{
    require_user();
    $rows = db()->query('SELECT book, summary, updated_at FROM bible_knowledge ORDER BY book')->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        $r['book'] = (int) $r['book'];
    }
    json_out(['books' => $rows]);
}

function route_knowledge_book(): void
{
    require_user();
    json_out(['knowledge' => find_knowledge(book_param($_GET['book'] ?? null))]);
}

function route_knowledge_save(): void
{
    $admin = require_admin();
    $book = book_param(input()['book'] ?? null);
    $summary = str_replace("\n", ' ', text_in('summary', KNOWLEDGE_SUMMARY_MAX, '한 줄 소개'));
    $content = text_in('content', KNOWLEDGE_CONTENT_MAX, '성경 지식 내용');
    if ($content === '') {
        fail('성경 지식 내용을 입력해 주세요.');
    }
    db()->prepare(<<<'SQL'
        INSERT INTO bible_knowledge (book, summary, content, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(book) DO UPDATE SET
            summary = excluded.summary, content = excluded.content,
            updated_at = excluded.updated_at, updated_by = excluded.updated_by
        SQL)->execute([$book, $summary, $content, now(), (int) $admin['id']]);
    json_out(['knowledge' => find_knowledge($book)]);
}

function route_knowledge_delete(): void
{
    require_admin();
    $book = book_param(input()['book'] ?? null);
    db()->prepare('DELETE FROM bible_knowledge WHERE book = ?')->execute([$book]);
    json_out(['knowledge' => null]);
}
