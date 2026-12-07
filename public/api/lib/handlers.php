<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

const NOTE_KINDS = ['meditation', 'thanks'];
const NOTE_MAX = 2000;
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_SECONDS = 900;

function handle_request(): void
{
    $routes = [
        'GET' => [
            'me' => 'route_me',
            'month' => 'route_month',
            'day' => 'route_day',
        ],
        'POST' => [
            'register' => 'route_register',
            'login' => 'route_login',
            'logout' => 'route_logout',
            'note_save' => 'route_note_save',
            'note_delete' => 'route_note_delete',
            'check' => 'route_check',
            'qt_save' => 'route_qt_save',
            'qt_delete' => 'route_qt_delete',
        ],
    ];
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $fn = $routes[$method][$_GET['r'] ?? ''] ?? null;
    if ($fn === null) {
        fail('지원하지 않는 요청입니다.', 404);
    }
    // Cross-site forms cannot set custom headers, so this blocks CSRF on state-changing calls.
    if ($method === 'POST' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'fetch') {
        fail('잘못된 요청입니다.', 403);
    }
    try {
        $fn();
    } catch (Throwable $e) {
        error_log('[bibleqt] ' . $e);
        fail('서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.', 500);
    }
}

// ---------- response / input helpers ----------

function json_out(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(string $message, int $status = 400): never
{
    json_out(['error' => $message], $status);
}

function input(): array
{
    static $in = null;
    if ($in === null) {
        $raw = file_get_contents('php://input');
        $in = $raw === '' ? [] : json_decode($raw, true);
        if (!is_array($in)) {
            fail('잘못된 요청입니다.');
        }
    }
    return $in;
}

function text_in(string $key, int $max, string $label): string
{
    $v = input()[$key] ?? '';
    if (!is_string($v)) {
        fail("{$label}이(가) 올바르지 않습니다.");
    }
    $v = trim(str_replace("\r\n", "\n", $v));
    if (mb_strlen($v) > $max) {
        fail("{$label}은(는) {$max}자 이하로 입력해 주세요.");
    }
    return $v;
}

function is_valid_date(mixed $d): bool
{
    return is_string($d)
        && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $m) === 1
        && checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
}

function date_param(?string $value): string
{
    if (!is_valid_date($value)) {
        fail('날짜가 올바르지 않습니다.');
    }
    return $value;
}

function past_or_today(string $date): string
{
    if ($date > today()) {
        fail('아직 오지 않은 날짜에는 기록할 수 없습니다.');
    }
    return $date;
}

// ---------- auth helpers ----------

function current_user(): ?array
{
    static $loaded = false, $user = null;
    if ($loaded) {
        return $user;
    }
    $loaded = true;
    if (!isset($_COOKIE[session_name_for_instance()])) {
        return null; // don't create sessions for anonymous readers
    }
    start_session();
    $uid = $_SESSION['uid'] ?? null;
    if (!is_int($uid)) {
        return null;
    }
    $st = db()->prepare('SELECT id, email, name, is_admin FROM users WHERE id = ?');
    $st->execute([$uid]);
    $user = $st->fetch() ?: null;
    return $user;
}

function session_name_for_instance(): string
{
    return 'bqt_sid' . str_replace('-', '_', instance_suffix());
}

function require_user(): array
{
    return current_user() ?? fail('로그인이 필요합니다.', 401);
}

function require_admin(): array
{
    $u = require_user();
    if (!$u['is_admin']) {
        fail('관리자만 사용할 수 있습니다.', 403);
    }
    return $u;
}

function public_user(?array $u): ?array
{
    return $u === null ? null : [
        'id' => (int) $u['id'],
        'email' => $u['email'],
        'name' => $u['name'],
        'is_admin' => (bool) $u['is_admin'],
    ];
}

function sign_in(int $uid): void
{
    start_session();
    session_regenerate_id(true);
    $_SESSION['uid'] = $uid;
}

// ---------- data helpers ----------

function find_qt(string $date): ?array
{
    $st = db()->prepare('SELECT date, title, reference, passage, commentary, updated_at FROM qt_days WHERE date = ?');
    $st->execute([$date]);
    return $st->fetch() ?: null;
}

function is_checked(int $uid, string $date): bool
{
    $st = db()->prepare('SELECT 1 FROM checks WHERE user_id = ? AND date = ?');
    $st->execute([$uid, $date]);
    return (bool) $st->fetchColumn();
}

function day_payload(string $date, ?array $u): array
{
    $notes = [];
    $checked = false;
    if ($u !== null) {
        $st = db()->prepare('SELECT id, kind, body, created_at, updated_at FROM notes WHERE user_id = ? AND date = ? ORDER BY created_at DESC, id DESC');
        $st->execute([$u['id'], $date]);
        $notes = array_map(fn ($n) => ['id' => (int) $n['id']] + $n, $st->fetchAll());
        $checked = is_checked((int) $u['id'], $date);
    }
    return ['date' => $date, 'qt' => find_qt($date), 'notes' => $notes, 'checked' => $checked];
}

/** Consecutive checked days ending today (or yesterday, if today isn't done yet). */
function streak(int $uid): int
{
    $st = db()->prepare('SELECT date FROM checks WHERE user_id = ? AND date <= ? ORDER BY date DESC LIMIT 1000');
    $st->execute([$uid, today()]);
    $dates = $st->fetchAll(PDO::FETCH_COLUMN);
    $expect = today();
    if (($dates[0] ?? null) !== $expect) {
        $expect = date('Y-m-d', strtotime('-1 day'));
    }
    $n = 0;
    foreach ($dates as $d) {
        if ($d !== $expect) {
            break;
        }
        $n++;
        $expect = date('Y-m-d', strtotime($expect . ' -1 day'));
    }
    return $n;
}

// ---------- routes ----------

function route_me(): void
{
    json_out(['user' => public_user(current_user()), 'today' => today()]);
}

function route_month(): void
{
    $ym = $_GET['ym'] ?? '';
    if (!is_string($ym) || !preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $ym)) {
        fail('월이 올바르지 않습니다.');
    }
    $st = db()->prepare('SELECT date FROM qt_days WHERE date LIKE ? ORDER BY date');
    $st->execute([$ym . '-%']);
    $qtDates = $st->fetchAll(PDO::FETCH_COLUMN);

    $checked = [];
    $streak = 0;
    if ($u = current_user()) {
        $st = db()->prepare('SELECT date FROM checks WHERE user_id = ? AND date LIKE ? ORDER BY date');
        $st->execute([$u['id'], $ym . '-%']);
        $checked = $st->fetchAll(PDO::FETCH_COLUMN);
        $streak = streak((int) $u['id']);
    }
    json_out([
        'ym' => $ym,
        'qt_dates' => $qtDates,
        'checked' => $checked,
        'completed' => count($checked),
        'streak' => $streak,
    ]);
}

function route_day(): void
{
    json_out(day_payload(date_param($_GET['date'] ?? null), current_user()));
}

function route_register(): void
{
    $name = text_in('name', 30, '이름');
    $email = strtolower(text_in('email', 254, '이메일'));
    $password = input()['password'] ?? '';
    if ($name === '') {
        fail('이름을 입력해 주세요.');
    }
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail('올바른 이메일 주소를 입력해 주세요.');
    }
    if (!is_string($password) || mb_strlen($password) < 8) {
        fail('비밀번호는 8자 이상이어야 합니다.');
    }
    if (strlen($password) > 200) {
        fail('비밀번호가 너무 깁니다.');
    }

    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $exists = $db->prepare('SELECT 1 FROM users WHERE email = ?');
        $exists->execute([$email]);
        if ($exists->fetchColumn()) {
            $db->exec('ROLLBACK');
            fail('이미 가입된 이메일입니다.', 409);
        }
        // The very first account becomes the site administrator.
        $isAdmin = (int) $db->query('SELECT COUNT(*) FROM users')->fetchColumn() === 0 ? 1 : 0;
        $db->prepare('INSERT INTO users (email, name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, ?)')
            ->execute([$email, $name, password_hash($password, PASSWORD_DEFAULT), $isAdmin, now()]);
        $uid = (int) $db->lastInsertId();
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->exec('ROLLBACK');
        }
        throw $e;
    }
    sign_in($uid);
    json_out(['user' => public_user(['id' => $uid, 'email' => $email, 'name' => $name, 'is_admin' => $isAdmin])]);
}

function route_login(): void
{
    $email = strtolower(text_in('email', 254, '이메일'));
    $password = input()['password'] ?? '';
    if ($email === '' || !is_string($password) || $password === '') {
        fail('이메일과 비밀번호를 입력해 주세요.');
    }
    $db = db();
    $since = time() - LOGIN_WINDOW_SECONDS;
    $st = $db->prepare('SELECT COUNT(*) FROM login_failures WHERE email = ? AND at > ?');
    $st->execute([$email, $since]);
    if ((int) $st->fetchColumn() >= LOGIN_MAX_FAILURES) {
        fail('로그인 시도가 너무 많습니다. 15분 후 다시 시도해 주세요.', 429);
    }

    $st = $db->prepare('SELECT id, email, name, is_admin, password_hash FROM users WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch() ?: null;
    // Verify against a dummy hash when the user doesn't exist to keep timing similar.
    $hash = $u['password_hash'] ?? '$2y$10$4PTM6091nJW/HzJM9YH2BOxB2C1y/VvwIato2EQU1qQUOT0fz.xi6';
    if (!password_verify($password, $hash) || $u === null) {
        $db->prepare('DELETE FROM login_failures WHERE at < ?')->execute([time() - 86400]);
        $db->prepare('INSERT INTO login_failures (email, at) VALUES (?, ?)')->execute([$email, time()]);
        fail('이메일 또는 비밀번호가 올바르지 않습니다.', 401);
    }
    $db->prepare('DELETE FROM login_failures WHERE email = ?')->execute([$email]);
    if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
        $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($password, PASSWORD_DEFAULT), $u['id']]);
    }
    sign_in((int) $u['id']);
    json_out(['user' => public_user($u)]);
}

function route_logout(): void
{
    if (isset($_COOKIE[session_name_for_instance()])) {
        start_session();
        $_SESSION = [];
        $p = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 3600,
            'path' => $p['path'],
            'secure' => $p['secure'],
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_destroy();
    }
    json_out(['user' => null]);
}

function route_note_save(): void
{
    $u = require_user();
    $in = input();
    $kind = $in['kind'] ?? '';
    if (!in_array($kind, NOTE_KINDS, true)) {
        fail('기록 종류가 올바르지 않습니다.');
    }
    $body = text_in('body', NOTE_MAX, '내용');
    if ($body === '') {
        fail('내용을 입력해 주세요.');
    }
    $db = db();
    $id = isset($in['id']) ? (int) $in['id'] : 0;
    if ($id > 0) {
        $st = $db->prepare('SELECT date FROM notes WHERE id = ? AND user_id = ?');
        $st->execute([$id, $u['id']]);
        $date = $st->fetchColumn();
        if ($date === false) {
            fail('기록을 찾을 수 없습니다.', 404);
        }
        $db->prepare('UPDATE notes SET kind = ?, body = ?, updated_at = ? WHERE id = ? AND user_id = ?')
            ->execute([$kind, $body, now(), $id, $u['id']]);
    } else {
        $date = past_or_today(date_param($in['date'] ?? null));
        $t = now();
        $db->prepare('INSERT INTO notes (user_id, date, kind, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
            ->execute([$u['id'], $date, $kind, $body, $t, $t]);
    }
    // Writing a meditation or thanks note marks the day as done.
    $wasChecked = is_checked((int) $u['id'], $date);
    if (!$wasChecked) {
        $db->prepare('INSERT OR IGNORE INTO checks (user_id, date, created_at) VALUES (?, ?, ?)')
            ->execute([$u['id'], $date, now()]);
    }
    json_out(day_payload($date, $u) + ['newly_checked' => !$wasChecked]);
}

function route_note_delete(): void
{
    $u = require_user();
    $id = (int) (input()['id'] ?? 0);
    $st = db()->prepare('SELECT date FROM notes WHERE id = ? AND user_id = ?');
    $st->execute([$id, $u['id']]);
    $date = $st->fetchColumn();
    if ($date === false) {
        fail('기록을 찾을 수 없습니다.', 404);
    }
    db()->prepare('DELETE FROM notes WHERE id = ? AND user_id = ?')->execute([$id, $u['id']]);
    json_out(day_payload($date, $u));
}

function route_check(): void
{
    $u = require_user();
    $date = past_or_today(date_param(input()['date'] ?? null));
    if (!empty(input()['checked'])) {
        db()->prepare('INSERT OR IGNORE INTO checks (user_id, date, created_at) VALUES (?, ?, ?)')
            ->execute([$u['id'], $date, now()]);
    } else {
        db()->prepare('DELETE FROM checks WHERE user_id = ? AND date = ?')->execute([$u['id'], $date]);
    }
    json_out(['date' => $date, 'checked' => is_checked((int) $u['id'], $date)]);
}

function route_qt_save(): void
{
    require_admin();
    $date = date_param(input()['date'] ?? null);
    $title = text_in('title', 100, '제목');
    $reference = text_in('reference', 100, '본문 범위');
    $passage = text_in('passage', 20000, '말씀 본문');
    $commentary = text_in('commentary', 20000, '해설');
    if ($passage === '' && $commentary === '') {
        fail('말씀 본문 또는 해설을 입력해 주세요.');
    }
    db()->prepare(<<<'SQL'
        INSERT INTO qt_days (date, title, reference, passage, commentary, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(date) DO UPDATE SET
            title = excluded.title, reference = excluded.reference, passage = excluded.passage,
            commentary = excluded.commentary, updated_at = excluded.updated_at
        SQL)->execute([$date, $title, $reference, $passage, $commentary, now()]);
    json_out(['qt' => find_qt($date)]);
}

function route_qt_delete(): void
{
    require_admin();
    $date = date_param(input()['date'] ?? null);
    db()->prepare('DELETE FROM qt_days WHERE date = ?')->execute([$date]);
    json_out(['qt' => null]);
}
