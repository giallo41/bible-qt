<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- 이용 안내 (how to use the site, notices) and 문의 (contact) ----------
// A small board anyone can read; admins write. Posts can be pinned to the top.
// "NEW" is worked out in the browser (posts from the last few days not opened there yet),
// since visitors who aren't signed in read it too.

const GUIDE_TITLE_MAX = 120;
const GUIDE_CONTENT_MAX = 50000;
/** Where 문의 goes. */
const CONTACT_TO = 'noah@bibleqt.org';
const CONTACT_MESSAGE_MAX = 3000;

function guide_post(int $id): ?array
{
    $st = db()->prepare('SELECT id, title, content, pinned, created_at, updated_at FROM guide_posts WHERE id = ?');
    $st->execute([$id]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return null;
    }
    $row['id'] = (int) $row['id'];
    $row['pinned'] = (bool) $row['pinned'];
    return $row;
}

/** Every post's title and dates: pinned first, then newest first. */
function route_guide_list(): void
{
    $rows = db()->query('SELECT id, title, pinned, created_at, updated_at FROM guide_posts ORDER BY pinned DESC, created_at DESC, id DESC')
        ->fetchAll(PDO::FETCH_ASSOC);
    foreach ($rows as &$r) {
        $r['id'] = (int) $r['id'];
        $r['pinned'] = (bool) $r['pinned'];
    }
    unset($r);
    json_out(['posts' => $rows]);
}

function route_guide_post(): void
{
    $id = (int) ($_GET['id'] ?? 0);
    $post = $id > 0 ? guide_post($id) : null;
    if ($post === null) {
        fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
    }
    json_out(['post' => $post]);
}

/** Create (no id) or update a post. Editing keeps the original date. */
function route_guide_save(): void
{
    $admin = require_admin();
    $title = str_replace("\n", ' ', text_in('title', GUIDE_TITLE_MAX, '제목'));
    $content = text_in('content', GUIDE_CONTENT_MAX, '내용');
    $pinned = !empty(input()['pinned']) ? 1 : 0;
    if ($title === '') {
        fail('제목을 입력해 주세요.');
    }
    if ($content === '') {
        fail('내용을 입력해 주세요.');
    }
    $id = (int) (input()['id'] ?? 0);
    if ($id <= 0) {
        db()->prepare('INSERT INTO guide_posts (title, content, pinned, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$title, $content, $pinned, now(), now(), (int) $admin['id']]);
        $id = (int) db()->lastInsertId();
    } else {
        if (guide_post($id) === null) {
            fail('글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
        }
        db()->prepare('UPDATE guide_posts SET title = ?, content = ?, pinned = ?, updated_at = ? WHERE id = ?')
            ->execute([$title, $content, $pinned, now(), $id]);
    }
    json_out(['post' => guide_post($id)]);
}

function route_guide_delete(): void
{
    require_admin();
    db()->prepare('DELETE FROM guide_posts WHERE id = ?')->execute([(int) (input()['id'] ?? 0)]);
    json_out(['ok' => true]);
}

/** 문의: an email to CONTACT_TO; replying to it answers the person who asked. */
function route_contact(): void
{
    // A field people never see: a bot that fills it in gets a quiet "sent".
    if (trim((string) (input()['website'] ?? '')) !== '') {
        json_out(['ok' => true]);
    }
    rate_limit('contact', ip_hash(), 5, 3600, '문의를 너무 많이 보냈어요. 1시간 뒤에 다시 시도해 주세요.');
    rate_limit('contact_all', 'all', 50, 86400, '오늘은 문의를 더 받을 수 없어요. 내일 다시 시도하거나 이메일로 직접 보내 주세요.');
    $name = preg_replace('/\s+/u', ' ', text_in('name', 30, '이름'));
    $email = strtolower(text_in('email', 254, '이메일'));
    $subject = preg_replace('/\s+/u', ' ', text_in('subject', 100, '제목'));
    $message = text_in('message', CONTACT_MESSAGE_MAX, '문의 내용');
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail('답장 받을 이메일 주소를 올바르게 입력해 주세요.');
    }
    if (mb_strlen($message) < 5) {
        fail('문의 내용을 조금 더 자세히 적어 주세요.');
    }
    $u = current_user();
    $who = $name !== '' ? "{$name} <{$email}>" : $email;
    $body = implode("\n", [
        'BibleQT 이용 안내 페이지에서 문의가 왔어요. 이 메일에 답장하면 문의한 분에게 바로 갑니다.',
        '',
        '보낸 사람: ' . $who,
        '회원: ' . ($u !== null ? "{$u['name']} ({$u['email']}, 회원 번호 {$u['id']})" : '로그인하지 않음'),
        '보낸 시각: ' . now() . ' (KST)',
        '',
        '---',
        $message,
        '---',
    ]);
    $title = '[BibleQT 문의] ' . ($subject !== '' ? $subject : mb_substr(preg_replace('/\s+/u', ' ', $message), 0, 40));
    if (!send_mail(CONTACT_TO, $title, $body, $email)) {
        fail('문의를 보내지 못했어요. 잠시 후 다시 시도하거나 ' . CONTACT_TO . '로 직접 메일을 보내 주세요.', 502);
    }
    json_out(['ok' => true]);
}
