<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

const NOTE_KINDS = ['meditation', 'thanks'];
const NOTE_MAX = 2000;
const COMMENT_MAX = 500;
const MAX_QUESTIONS = 2;
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_SECONDS = 900;

function handle_request(): void
{
    $routes = [
        'GET' => [
            'me' => 'route_me',
            'month' => 'route_month',
            'day' => 'route_day',
            'my_stats' => 'route_my_stats',
            'my_done_log' => 'route_my_done_log',
            'my_notes' => 'route_my_notes',
            'my_highlights' => 'route_my_highlights',
            'my_awards' => 'route_my_awards',
            'my_comments' => 'route_my_comments',
            'my_reports' => 'route_my_reports',
            'my_report' => 'route_my_report',
            'my_notice' => 'route_my_notice',
            'my_overlay' => 'route_my_overlay',
            'admin_notices' => 'route_admin_notices',
            'admin_overlays' => 'route_admin_overlays',
            'my_books' => 'route_my_books',
            'plan' => 'route_plan',
            'qt_usage' => 'route_qt_usage',
            'admin_stats' => 'route_admin_stats',
            'admin_user' => 'route_admin_user',
            'admin_done_log' => 'route_admin_done_log',
            'admin_user_activity' => 'route_admin_user_activity',
            'admin_hosting' => 'route_admin_hosting',
            'admin_visits' => 'route_admin_visits',
            'admin_youtube' => 'route_admin_youtube',
            'admin_members' => 'route_admin_members',
            'admin_groups' => 'route_admin_groups',
            'prayers' => 'route_prayers',
            'export_notes' => 'route_export_notes',
            'export_highlights' => 'route_export_highlights',
            'knowledge_list' => 'route_knowledge_list',
            'knowledge_book' => 'route_knowledge_book',
            'guide_list' => 'route_guide_list',
            'guide_post' => 'route_guide_post',
            'admin_report' => 'route_admin_report',
            'admin_report_preview' => 'route_admin_report_preview',
            'push_key' => 'route_push_key',
        ],
        'POST' => [
            'register' => 'route_register',
            'login' => 'route_login',
            'password_forgot' => 'route_password_forgot',
            'logout' => 'route_logout',
            'note_save' => 'route_note_save',
            'note_delete' => 'route_note_delete',
            'check' => 'route_check',
            'plan_check' => 'route_plan_check',
            'qt_save' => 'route_qt_save',
            'qt_move' => 'route_qt_move',
            'overlay_seen' => 'route_overlay_seen',
            'admin_overlay_save' => 'route_admin_overlay_save',
            'admin_overlay_delete' => 'route_admin_overlay_delete',
            'qt_delete' => 'route_qt_delete',
            'qt_schedule' => 'route_qt_schedule',
            'qt_reopen' => 'route_qt_reopen',
            'qt_reopen_cancel' => 'route_qt_reopen_cancel',
            'qt_image_upload' => 'route_qt_image_upload',
            'knowledge_save' => 'route_knowledge_save',
            'knowledge_delete' => 'route_knowledge_delete',
            'knowledge_like' => 'route_knowledge_like',
            'guide_save' => 'route_guide_save',
            'guide_delete' => 'route_guide_delete',
            'contact' => 'route_contact',
            'report_cron' => 'route_report_cron',
            'admin_report_set' => 'route_admin_report_set',
            'admin_report_message' => 'route_admin_report_message',
            'admin_report_test' => 'route_admin_report_test',
            'highlight_toggle' => 'route_highlight_toggle',
            'highlight_delete' => 'route_highlight_delete',
            'admin_note_share' => 'route_admin_note_share',
            'note_like' => 'route_note_like',
            'comment_save' => 'route_comment_save',
            'comment_delete' => 'route_comment_delete',
            'comment_like' => 'route_comment_like',
            'push_subscribe' => 'route_push_subscribe',
            'push_unsubscribe' => 'route_push_unsubscribe',
            'push_test' => 'route_push_test',
            'account_update' => 'route_account_update',
            'account_password' => 'route_account_password',
            'account_email' => 'route_account_email',
            'account_share' => 'route_account_share',
            'account_lang' => 'route_account_lang',
            'account_welcome' => 'route_account_welcome',
            'prayer_save' => 'route_prayer_save',
            'prayer_answered' => 'route_prayer_answered',
            'prayer_arrange' => 'route_prayer_arrange',
            'prayer_delete' => 'route_prayer_delete',
            'prayer_like' => 'route_prayer_like',
            'prayer_comment_save' => 'route_prayer_comment_save',
            'prayer_comment_delete' => 'route_prayer_comment_delete',
            'admin_group_save' => 'route_admin_group_save',
            'admin_group_delete' => 'route_admin_group_delete',
            'admin_group_member' => 'route_admin_group_member',
            'admin_member_update' => 'route_admin_member_update',
            'admin_member_reset_password' => 'route_admin_member_reset_password',
            'admin_member_delete' => 'route_admin_member_delete',
            'visit' => 'route_visit',
            'track_youtube' => 'route_track_youtube',
            'admin_music_set' => 'route_admin_music_set',
            'admin_notice_send' => 'route_admin_notice_send',
            'admin_notice_delete' => 'route_admin_notice_delete',
            'notice_cron' => 'route_notice_cron',
            'traffic' => 'route_traffic',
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
    $body = json_encode($data, JSON_UNESCAPED_UNICODE);
    if (function_exists('push_pending') && push_pending()) {
        // Notifications go out after this reply (push_flush runs at shutdown): finish the
        // reply first so the tap that caused them is not kept waiting.
        header('Content-Length: ' . strlen($body));
        header('Connection: close');
        echo $body;
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        flush();
        exit;
    }
    echo $body;
    exit;
}

function fail(string $message, int $status = 400): never
{
    json_out(['error' => $message], $status);
}

/** The largest JSON request body we accept. Longest legitimate field (knowledge content,
 *  50k chars) is ~150 KB in UTF-8 Korean, so this is a comfortable ceiling. */
const MAX_BODY_BYTES = 512 * 1024;

function input(): array
{
    static $in = null;
    if ($in === null) {
        if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > MAX_BODY_BYTES) {
            fail('요청이 너무 큽니다.', 413);
        }
        $raw = file_get_contents('php://input', false, null, 0, MAX_BODY_BYTES + 1);
        if ($raw !== false && strlen($raw) > MAX_BODY_BYTES) {
            fail('요청이 너무 큽니다.', 413);
        }
        $in = ($raw === '' || $raw === false) ? [] : json_decode($raw, true);
        if (!is_array($in)) {
            fail('잘못된 요청입니다.');
        }
    }
    return $in;
}

/** A per-day, per-deployment hash of the caller's IP: a stable rate-limit key that stores no raw IP. */
function ip_hash(): string
{
    return hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . '|' . date('Y-m-d') . '|' . data_dir());
}

/**
 * Sliding-window rate limit. Records this call under ($bucket, $key) and fails with 429 once
 * more than $max calls land within $window seconds. Used to blunt application-level floods
 * (bursts of sign-ups, password hashing, visit rows) from a single source.
 */
function rate_limit(string $bucket, string $key, int $max, int $window, string $message): void
{
    $db = db();
    $now = time();
    $db->prepare('DELETE FROM rate_hits WHERE bucket = ? AND at < ?')->execute([$bucket, $now - $window]);
    $st = $db->prepare('SELECT COUNT(*) FROM rate_hits WHERE bucket = ? AND key = ? AND at > ?');
    $st->execute([$bucket, $key, $now - $window]);
    $hits = (int) $st->fetchColumn();
    $st->closeCursor(); // an open read would keep its lock, and two requests at once would block each other's insert
    if ($hits >= $max) {
        fail($message, 429);
    }
    $db->prepare('INSERT INTO rate_hits (bucket, key, at) VALUES (?, ?, ?)')->execute([$bucket, $key, $now]);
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

/** Visitors who aren't signed in can read only the most recent days (today included). */
const GUEST_DAYS = 7;

function guest_from(): string
{
    return date('Y-m-d', strtotime(today() . ' -' . (GUEST_DAYS - 1) . ' days'));
}

/** Days after today stay hidden from everyone but admins, who prepare them ahead. */
function can_view_date(string $date, ?array $u): bool
{
    return $date <= today() || ($u !== null && (bool) $u['is_admin']);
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
    $st = db()->prepare('SELECT id, email, name, is_admin, token_version, must_change_password, timezone FROM users WHERE id = ?');
    $st->execute([$uid]);
    $user = $st->fetch() ?: null;
    // A password change/reset elsewhere bumps token_version: this session is then stale.
    if ($user !== null && (int) ($_SESSION['tv'] ?? 0) !== (int) $user['token_version']) {
        $_SESSION = [];
        $user = null;
    }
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
    if ($u === null) {
        return null;
    }
    $st = db()->prepare('SELECT share_default, show_welcome, lang FROM users WHERE id = ?');
    $st->execute([(int) $u['id']]);
    $set = $st->fetch();
    return [
        'id' => (int) $u['id'],
        'email' => $u['email'],
        'name' => $u['name'],
        'is_admin' => (bool) $u['is_admin'],
        'groups' => user_groups((int) $u['id']),
        'share_default' => ($set['share_default'] ?? null) === 'group' ? 'group' : 'all',
        'show_welcome' => (bool) ($set['show_welcome'] ?? 0),
        'lang' => $set['lang'] ?? null,
    ];
}

function sign_in(int $uid, int $tokenVersion = 0): void
{
    start_session();
    session_regenerate_id(true);
    $_SESSION['uid'] = $uid;
    $_SESSION['tv'] = $tokenVersion;
}

// ---------- data helpers ----------

function find_qt(string $date): ?array
{
    $st = db()->prepare('SELECT date, source_date, title, reference, passage, commentary, question1, question2, youtube_url, updated_at FROM qt_view WHERE date = ?');
    $st->execute([$date]);
    $qt = $st->fetch();
    if (!$qt) {
        return null;
    }
    $qt['questions'] = array_values(array_filter([$qt['question1'], $qt['question2']], fn ($q) => $q !== ''));
    unset($qt['question1'], $qt['question2']);
    return $qt;
}

/** The date that holds this day's passage: its own, or the original's when the day is a 다시 공개. */
function qt_source(string $date): string
{
    $st = db()->prepare('SELECT source_date FROM qt_days WHERE date = ?');
    $st->execute([$date]);
    return $st->fetchColumn() ?: $date;
}

/** Every date a passage opens on, the original's first. */
function qt_open_dates(string $source): array
{
    $st = db()->prepare('SELECT date FROM qt_days WHERE date = :s OR source_date = :s ORDER BY source_date IS NOT NULL, date');
    $st->execute([':s' => $source]);
    return $st->fetchAll(PDO::FETCH_COLUMN);
}

/** For a passage opened again: its earlier dates holding notes this member may read (their own or shared), latest first. */
function earlier_openings(string $date, int $uid): array
{
    $visible = NOTE_VISIBLE_SQL;
    $st = db()->prepare(<<<SQL
        SELECT q.date, COUNT(*) AS notes
        FROM qt_days q JOIN notes n ON n.date = q.date
        WHERE (q.date = :src OR q.source_date = :src) AND q.date < :date AND q.date <= :today
            AND (n.user_id = :viewer OR {$visible})
        GROUP BY q.date ORDER BY q.date DESC
        SQL);
    $st->execute([':src' => qt_source($date), ':date' => $date, ':today' => today(), ':viewer' => $uid]);
    return array_map(fn ($r) => ['date' => $r['date'], 'notes' => (int) $r['notes']], $st->fetchAll());
}

function is_checked(int $uid, string $date): bool
{
    $st = db()->prepare('SELECT 1 FROM checks WHERE user_id = ? AND date = ?');
    $st->execute([$uid, $date]);
    return (bool) $st->fetchColumn();
}

/** Whether a day already counts toward 성경 읽기 (same rule as route_my_books): done in 오늘 QT or 권별 QT. */
function counts_for_books(int $uid, string $date): bool
{
    $st = db()->prepare('SELECT EXISTS (SELECT 1 FROM checks WHERE user_id = :u AND date = :d AND date <= :t)
        OR EXISTS (SELECT 1 FROM plan_checks WHERE user_id = :u AND date = :d)');
    $st->execute([':u' => $uid, ':d' => $date, ':t' => today()]);
    return (bool) $st->fetchColumn();
}

function day_payload(string $date, ?array $u): array
{
    $notes = [];
    $checked = false;
    $highlights = [];
    $uid = $u === null ? 0 : (int) $u['id'];
    if ($u !== null) {
        $st = db()->prepare('SELECT n.id, n.kind, n.body, n.is_public, n.created_at, n.updated_at, (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id) AS like_count FROM notes n WHERE n.user_id = ? AND n.date = ? ORDER BY n.created_at DESC, n.id DESC');
        $st->execute([$uid, $date]);
        $rows = $st->fetchAll();
        $notes = with_share(
            array_map(fn ($n) => ['id' => (int) $n['id'], 'is_public' => (bool) $n['is_public'], 'like_count' => (int) $n['like_count']] + $n, $rows),
            array_map('intval', array_column($rows, 'is_public', 'id')),
        );
        $checked = is_checked($uid, $date);
        $highlights = day_highlights($uid, $date);
    }
    // Notes other people chose to share for this date: with everyone who can open the passage,
    // or with a group this viewer is in. A note shared from 권별 QT on a passage not yet released as 오늘 QT shows at once.
    $visible = NOTE_VISIBLE_SQL;
    $st = db()->prepare(<<<SQL
        SELECT n.id, n.user_id, n.kind, n.body, n.is_public, n.created_at, n.updated_at, u.name AS author,
            (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id) AS like_count,
            EXISTS (SELECT 1 FROM note_likes l WHERE l.note_id = n.id AND l.user_id = :viewer) AS liked
        FROM notes n JOIN users u ON u.id = n.user_id
        WHERE n.date = :date AND n.user_id <> :viewer AND {$visible}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 100
        SQL);
    $st->execute([':viewer' => $uid, ':date' => $date]);
    $rows = $st->fetchAll();
    $groupNames = note_group_names(array_column(array_filter($rows, fn ($n) => (int) $n['is_public'] === SHARE_GROUP), 'id'), $uid);
    // For an admin, who can change where a note is shared: the groups its writer is in now.
    $writerGroups = $u !== null && $u['is_admin'] ? group_names_by_user(array_column($rows, 'user_id')) : null;
    $shared = array_map(fn ($n) => ($writerGroups === null ? [] : ['author_groups' => $writerGroups[(int) $n['user_id']] ?? []]) + [
        'id' => (int) $n['id'],
        'is_public' => true,
        'share' => share_name((int) $n['is_public']),
        'groups' => $groupNames[(int) $n['id']] ?? [],
        'like_count' => (int) $n['like_count'],
        'liked' => (bool) $n['liked'],
    ] + array_diff_key($n, ['user_id' => 0]), $rows);
    // Notes shared only with groups this viewer isn't in: just how many, nothing about them.
    $st = db()->prepare(<<<SQL
        SELECT COUNT(*) FROM notes n
        WHERE n.date = :date AND n.user_id <> :viewer AND n.is_public = 2 AND NOT {$visible}
        SQL);
    $st->execute([':viewer' => $uid, ':date' => $date]);
    $hidden = (int) $st->fetchColumn();
    // Comments go with every shared note on screen: others' and my own.
    $open = array_merge(
        array_column($shared, 'id'),
        array_column(array_filter($notes, fn ($n) => $n['is_public']), 'id'),
    );
    $comments = note_comments($open, $u);
    foreach ($shared as &$n) {
        $n['comments'] = $comments[$n['id']] ?? [];
    }
    unset($n);
    foreach ($notes as &$n) {
        $n['comments'] = $comments[$n['id']] ?? [];
    }
    unset($n);
    return [
        'date' => $date,
        'qt' => find_qt($date),
        'notes' => $notes,
        'checked' => $checked,
        'highlights' => $highlights,
        'shared' => $shared,
        'shared_hidden' => $hidden,
        'earlier' => $uid > 0 ? earlier_openings($date, $uid) : [], // visitors can't open older days
    ];
}

/**
 * Comments on the given notes, oldest first, grouped by note id. `mine` and `can_delete`
 * are said for the viewer (a comment can be removed by its writer, the note's writer or an
 * admin); `by_author` marks a reply from the note's own writer.
 */
function note_comments(array $noteIds, ?array $u): array
{
    if (!$noteIds) {
        return [];
    }
    $uid = $u === null ? 0 : (int) $u['id'];
    $admin = $u !== null && (bool) $u['is_admin'];
    $in = implode(',', array_fill(0, count($noteIds), '?'));
    $st = db()->prepare(<<<SQL
        SELECT c.id, c.note_id, c.user_id, c.body, c.created_at, u.name AS author, n.user_id AS note_user,
            (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) AS like_count,
            EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?) AS liked
        FROM note_comments c
        JOIN users u ON u.id = c.user_id
        JOIN notes n ON n.id = c.note_id
        WHERE c.note_id IN ({$in})
        ORDER BY c.created_at, c.id
        SQL);
    $st->execute([$uid, ...array_map('intval', $noteIds)]);
    $out = [];
    foreach ($st->fetchAll() as $c) {
        $mine = (int) $c['user_id'] === $uid;
        $out[(int) $c['note_id']][] = [
            'id' => (int) $c['id'],
            'body' => $c['body'],
            'author' => $c['author'],
            'created_at' => $c['created_at'],
            'by_author' => (int) $c['user_id'] === (int) $c['note_user'],
            'mine' => $mine,
            'can_delete' => $mine || $admin || (int) $c['note_user'] === $uid,
            'like_count' => (int) $c['like_count'],
            'liked' => (bool) $c['liked'],
        ];
    }
    return $out;
}

/** Highlighted passage lines (0-based index of non-empty lines) for one day. */
function day_highlights(int $uid, string $date): array
{
    $st = db()->prepare('SELECT line, text FROM highlights WHERE user_id = ? AND date = ? ORDER BY line');
    $st->execute([$uid, $date]);
    return array_map(fn ($h) => ['line' => (int) $h['line'], 'text' => $h['text']], $st->fetchAll());
}

/** Mark the day's 오늘 QT done, today (the member's local date), whichever day's passage it is. */
function add_check(int $uid, string $date): void
{
    db()->prepare('INSERT OR IGNORE INTO checks (user_id, date, created_at, done_on) VALUES (?, ?, ?, ?)')
        ->execute([$uid, $date, now(), today()]);
}

/** Mark a 권별 QT done, today (the member's local date). False when it already was. */
function add_plan_check(int $uid, string $date): bool
{
    $st = db()->prepare('INSERT OR IGNORE INTO plan_checks (user_id, date, done_at, done_on) VALUES (?, ?, ?, ?)');
    $st->execute([$uid, $date, now(), today()]);
    return $st->rowCount() > 0;
}

/**
 * Everything member :u completed, 오늘 QT and 권별 QT alike: the passage's `date`, the `day` it was
 * actually done and when. done_on is empty only for one saved by the previous version while a
 * deploy was under way.
 */
const DONE_SQL = <<<'SQL'
    SELECT date, COALESCE(NULLIF(done_on, ''), substr(created_at, 1, 10)) AS day, created_at AS done_at, 'qt' AS source
        FROM checks WHERE user_id = :u
    UNION ALL
    SELECT date, COALESCE(NULLIF(done_on, ''), substr(done_at, 1, 10)), done_at, 'plan'
        FROM plan_checks WHERE user_id = :u
    SQL;

/**
 * The days this member actually did a QT (오늘 QT or 권별 QT), oldest first: several passages done
 * on one day are one day. Statistics, streaks and badges all count these, not the passages' own dates.
 */
function done_days(int $uid): array
{
    $st = db()->prepare('SELECT DISTINCT day FROM (' . DONE_SQL . ') ORDER BY day');
    $st->execute([':u' => $uid]);
    return $st->fetchAll(PDO::FETCH_COLUMN);
}

/** Consecutive days with a QT done, ending today (or yesterday, if today isn't done yet). */
function streak(int $uid): int
{
    $dates = array_reverse(array_filter(done_days($uid), fn ($d) => $d <= today()));
    $expect = today();
    if (($dates[0] ?? null) !== $expect) {
        $expect = date('Y-m-d', strtotime($expect . ' -1 day'));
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
    $u = current_user();
    $tz = viewer_timezone_name();
    if ($u !== null && $tz !== '' && $tz !== ($u['timezone'] ?? '')) {
        // Remembered for the weekly report, sent at Sunday 09:00 where the member is.
        db()->prepare('UPDATE users SET timezone = ? WHERE id = ?')->execute([$tz, $u['id']]);
    }
    notice_nudge(); // every page load: send a scheduled 공지 whose time has come
    json_out([
        'user' => public_user($u),
        'today' => today(),
        'must_change_password' => $u !== null && (bool) $u['must_change_password'],
        'guest_days' => GUEST_DAYS,
        'new_comments' => $u === null ? 0 : count_new_comments((int) $u['id']),
        'new_likes' => $u === null ? 0 : count_new_likes((int) $u['id']),
        'new_reports' => $u === null ? 0 : count_new_reports((int) $u['id']),
        'new_prayers' => $u === null ? [] : new_prayer_groups((int) $u['id']),
        'music_url' => music_url(),
        'prayer_music_url' => prayer_music_url(),
        'christmas' => christmas_qt(),
        'overlay' => due_overlay($u),
    ]);
}

function route_month(): void
{
    $ym = $_GET['ym'] ?? '';
    if (!is_string($ym) || !preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $ym)) {
        fail('월이 올바르지 않습니다.');
    }
    $u = current_user();
    $until = $u !== null && $u['is_admin'] ? '9999-12-31' : today();
    $st = db()->prepare('SELECT date FROM qt_days WHERE date LIKE ? AND date <= ? ORDER BY date');
    $st->execute([$ym . '-%', $until]);
    $qtDates = $st->fetchAll(PDO::FETCH_COLUMN);

    $checked = [];
    $streak = 0;
    if ($u) {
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
    $date = date_param($_GET['date'] ?? null);
    $u = current_user();
    // 권별 QT (plan=1): signed-in members may read any entered QT, including days not yet released.
    $planRead = $u !== null && !empty($_GET['plan']) && find_qt($date) !== null;
    if (!$planRead && !can_view_date($date, $u)) {
        fail('아직 공개되지 않은 날짜입니다.', 403);
    }
    if ($u === null && $date < guest_from()) {
        // Older days are for members: say so instead of sending the passage or shared notes.
        json_out([
            'date' => $date, 'qt' => null, 'notes' => [], 'checked' => false, 'highlights' => [], 'shared' => [],
            'locked' => true, 'guest_from' => guest_from(),
        ]);
    }
    json_out(day_payload($date, $u));
}

function route_register(): void
{
    // Sign-ups run bcrypt and grow the users table, so cap how many one source can make.
    rate_limit('register', ip_hash(), 10, 3600, '가입 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    $name = name_in();
    $email = email_in();
    $password = input()['password'] ?? '';
    check_new_password($password);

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
        // Never reuse a deleted account's id (see retired_user_ids).
        $id = 1 + (int) $db->query('SELECT MAX(COALESCE((SELECT MAX(id) FROM users), 0), COALESCE((SELECT MAX(id) FROM retired_user_ids), 0))')->fetchColumn();
        $db->prepare('INSERT INTO users (id, email, name, password_hash, is_admin, created_at, last_login_at, show_welcome) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
            ->execute([$id, $email, $name, password_hash($password, PASSWORD_DEFAULT), $isAdmin, now(), now()]);
        $uid = $id;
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

/** "더 이상 보지 않기" on the 처음 오신 분 안내 (unticking it turns the guide back on). */
function route_account_welcome(): void
{
    $u = require_user();
    db()->prepare('UPDATE users SET show_welcome = ? WHERE id = ?')->execute([empty(input()['show']) ? 0 : 1, $u['id']]);
    json_out(['user' => public_user($u)]);
}

function route_login(): void
{
    // Each attempt runs bcrypt (even for unknown emails), so cap attempts per source to
    // blunt credential-stuffing and CPU-exhaustion floods; the per-email limit is below.
    rate_limit('login_ip', ip_hash(), 40, LOGIN_WINDOW_SECONDS, '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.');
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

    $st = $db->prepare('SELECT id, email, name, is_admin, password_hash, token_version, must_change_password,
        temp_password_hash, temp_password_expires FROM users WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch() ?: null;
    $st->closeCursor(); // as in rate_limit(): checking the password takes long enough for logins to meet here
    // Verify against a dummy hash when the user doesn't exist to keep timing similar.
    $hash = $u['password_hash'] ?? '$2y$10$4PTM6091nJW/HzJM9YH2BOxB2C1y/VvwIato2EQU1qQUOT0fz.xi6';
    $ok = password_verify($password, $hash) && $u !== null;
    // An emailed temporary password also works until it expires.
    $viaTemp = !$ok && $u !== null && $u['temp_password_hash'] !== null
        && (int) $u['temp_password_expires'] >= time()
        && password_verify($password, $u['temp_password_hash']);
    if (!$ok && !$viaTemp) {
        $db->prepare('DELETE FROM login_failures WHERE at < ?')->execute([time() - 86400]);
        $db->prepare('INSERT INTO login_failures (email, at) VALUES (?, ?)')->execute([$email, time()]);
        fail('이메일 또는 비밀번호가 올바르지 않습니다.', 401);
    }
    $db->prepare('DELETE FROM login_failures WHERE email = ?')->execute([$email]);
    $db->prepare('UPDATE users SET last_login_at = ? WHERE id = ?')->execute([now(), $u['id']]);
    if ($viaTemp) {
        // The temporary password becomes the password (signing out other sessions),
        // and the member is asked to choose a new one right away.
        $u['token_version'] = set_password((int) $u['id'], $password, true);
        $u['must_change_password'] = 1;
    } elseif ($u['temp_password_hash'] !== null) {
        // They remembered their password: the emailed one is no longer needed.
        $db->prepare('UPDATE users SET temp_password_hash = NULL, temp_password_expires = NULL WHERE id = ?')->execute([$u['id']]);
    }
    if (!$viaTemp && password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
        $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($password, PASSWORD_DEFAULT), $u['id']]);
    }
    sign_in((int) $u['id'], (int) $u['token_version']);
    json_out(['user' => public_user($u), 'must_change_password' => (bool) $u['must_change_password']]);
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

/** Notes shared now, 묵상 and 감사 together. */
function share_count(int $uid): int
{
    $st = db()->prepare('SELECT COUNT(*) FROM notes WHERE user_id = ? AND is_public <> 0');
    $st->execute([$uid]);
    return (int) $st->fetchColumn();
}

/** Completions, 오늘 QT and 권별 QT together (a passage done as both counts twice). */
function qt_count(int $uid): int
{
    $st = db()->prepare('SELECT (SELECT COUNT(*) FROM checks WHERE user_id = :u) + (SELECT COUNT(*) FROM plan_checks WHERE user_id = :u)');
    $st->execute([':u' => $uid]);
    return (int) $st->fetchColumn();
}

const SHARE_CHEERS = [1, 5, 10, 20, 30, 40, 50, 100, 200, 300, 400, 500];

/**
 * A note went from $was to $level: the step to celebrate (see SHARE_CHEERS: the nth shared note, 묵상 and
 * 감사 together), or 0. Each step is given once, even if notes are deleted and shared again.
 */
function share_cheer(int $uid, int $level, int $was): int
{
    if ($level === SHARE_NONE || $was !== SHARE_NONE) {
        return 0;
    }
    $n = share_count($uid);
    if (!in_array($n, SHARE_CHEERS, true)) {
        return 0;
    }
    $st = db()->prepare('UPDATE users SET share_cheered = ? WHERE id = ? AND share_cheered < ?');
    $st->execute([$n, $uid, $n]);
    return $st->rowCount() > 0 ? $n : 0;
}

const QT_CHEERS = [5, 10, 20, 30, 40, 50, 100, 200, 300, 400, 500];

/**
 * A QT was just completed: the step to celebrate, counting 오늘 QT and 권별 QT together (a passage
 * done as both counts twice), or 0. Each step is given once, even if completions are undone and redone.
 */
function qt_cheer(int $uid): int
{
    $n = qt_count($uid);
    if (!in_array($n, QT_CHEERS, true)) {
        return 0;
    }
    $st = db()->prepare('UPDATE users SET qt_cheered = ? WHERE id = ? AND qt_cheered < ?');
    $st->execute([$n, $uid, $n]);
    return $st->rowCount() > 0 ? $n : 0;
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
    // Written from 권별 QT: allowed on any entered QT (even before release) and counts as a
    // 권별 QT completion — never as an 오늘 QT check-in, which is what streak badges count.
    $fromPlan = ($in['source'] ?? '') === 'plan';
    $db = db();
    $id = isset($in['id']) ? (int) $in['id'] : 0;
    if ($id > 0) {
        $st = $db->prepare('SELECT date, is_public FROM notes WHERE id = ? AND user_id = ?');
        $st->execute([$id, $u['id']]);
        $old = $st->fetch() ?: fail('기록을 찾을 수 없습니다.', 404);
        $date = $old['date'];
        $was = (int) $old['is_public'];
        $level = share_in($in, (int) $u['id'], $was);
        check_can_share((int) $u['id'], $level, $was);
        $db->prepare('UPDATE notes SET kind = ?, body = ?, is_public = ?, updated_at = ? WHERE id = ? AND user_id = ?')
            ->execute([$kind, $body, $level, now(), $id, $u['id']]);
        set_note_groups($id, (int) $u['id'], $level, $was);
    } else {
        $date = date_param($in['date'] ?? null);
        if ($fromPlan) {
            if (find_qt($date) === null) {
                fail('묵상을 남길 수 있는 QT가 아닙니다.');
            }
        } else {
            past_or_today($date);
        }
        $level = share_in($in, (int) $u['id'], SHARE_NONE);
        check_can_share((int) $u['id'], $level, SHARE_NONE);
        $t = now();
        $db->prepare('INSERT INTO notes (user_id, date, kind, body, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$u['id'], $date, $kind, $body, $level, $t, $t]);
        set_note_groups((int) $db->lastInsertId(), (int) $u['id'], $level, SHARE_NONE);
    }
    $cheer = share_cheer((int) $u['id'], $level, $was ?? SHARE_NONE);
    // book_day: this note made the day newly count toward 성경 읽기, so it may have finished a book.
    $counted = counts_for_books((int) $u['id'], $date);
    if ($fromPlan) {
        $before = award_counts((int) $u['id']);
        $newlyDone = add_plan_check((int) $u['id'], $date);
        $earned = earned_awards((int) $u['id'], $before);
        $st = $db->prepare('SELECT done_at FROM plan_checks WHERE user_id = ? AND date = ?');
        $st->execute([$u['id'], $date]);
        json_out(day_payload($date, $u) + ['newly_plan_done' => $newlyDone, 'plan_done_at' => $st->fetchColumn() ?: null, 'new_awards' => $earned, 'book_day' => !$counted,
            'share_cheer' => $cheer, 'qt_cheer' => $newlyDone ? qt_cheer((int) $u['id']) : 0]);
    }
    // Writing a meditation or thanks note marks the day as done (never a day still to come, or without a QT).
    $wasChecked = is_checked((int) $u['id'], $date);
    $newlyChecked = !$wasChecked && $date <= today() && find_qt($date) !== null;
    $earned = [];
    $qtCheer = 0;
    if ($newlyChecked) {
        $before = award_counts((int) $u['id']);
        add_check((int) $u['id'], $date);
        $earned = earned_awards((int) $u['id'], $before);
        $qtCheer = qt_cheer((int) $u['id']);
    }
    json_out(day_payload($date, $u) + ['newly_checked' => $newlyChecked, 'new_awards' => $earned,
        'book_day' => !$counted && counts_for_books((int) $u['id'], $date), 'share_cheer' => $cheer, 'qt_cheer' => $qtCheer]);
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
    $counted = counts_for_books((int) $u['id'], $date);
    $wasChecked = is_checked((int) $u['id'], $date);
    $earned = [];
    $cheer = 0;
    if (!empty(input()['checked'])) {
        if (find_qt($date) === null) {
            fail('이 날은 말씀이 없어서 QT 완료로 체크할 수 없어요.');
        }
        $before = award_counts((int) $u['id']);
        add_check((int) $u['id'], $date);
        $earned = earned_awards((int) $u['id'], $before);
        $cheer = $wasChecked ? 0 : qt_cheer((int) $u['id']);
    } else {
        db()->prepare('DELETE FROM checks WHERE user_id = ? AND date = ?')->execute([$u['id'], $date]);
    }
    json_out(['date' => $date, 'checked' => is_checked((int) $u['id'], $date), 'new_awards' => $earned,
        'book_day' => !$counted && counts_for_books((int) $u['id'], $date), 'qt_cheer' => $cheer]);
}

function route_qt_save(): void
{
    require_admin();
    $date = date_param(input()['date'] ?? null);
    $title = text_in('title', 100, '제목');
    $reference = text_in('reference', 100, '본문 범위');
    $passage = text_in('passage', 20000, '말씀 본문');
    $commentary = text_in('commentary', 20000, '해설');
    $questions = input()['questions'] ?? [];
    if (!is_array($questions)) {
        fail('묵상 질문이 올바르지 않습니다.');
    }
    $questions = array_values(array_filter(array_map(
        fn ($q) => is_string($q) ? trim(str_replace("\r\n", "\n", $q)) : '',
        $questions,
    ), fn ($q) => $q !== ''));
    if (count($questions) > MAX_QUESTIONS) {
        fail('묵상 질문은 최대 ' . MAX_QUESTIONS . '개까지 등록할 수 있습니다.');
    }
    foreach ($questions as $q) {
        if (mb_strlen($q) > 500) {
            fail('묵상 질문은 500자 이내로 입력해 주세요.');
        }
    }
    $youtube = normalize_youtube_url(text_in('youtube_url', 500, '유튜브 링크'));
    if ($passage === '' && $commentary === '') {
        fail('말씀 본문 또는 해설을 입력해 주세요.');
    }
    // 권별 QT registers new entries by picking a date: never overwrite another day's QT.
    if (!empty(input()['create_only']) && ($taken = find_qt($date)) !== null) {
        fail("그 날짜에는 이미 QT가 있어요 ({$taken['reference']} {$taken['title']}). 다른 날짜를 골라 주세요.", 409);
    }
    // A 다시 공개 day shows the original's passage: edit it there, for every date it opens on.
    db()->prepare(<<<'SQL'
        INSERT INTO qt_days (date, title, reference, passage, commentary, question1, question2, youtube_url, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(date) DO UPDATE SET
            title = excluded.title, reference = excluded.reference, passage = excluded.passage,
            commentary = excluded.commentary, question1 = excluded.question1, question2 = excluded.question2,
            youtube_url = excluded.youtube_url, updated_at = excluded.updated_at
        SQL)->execute([qt_source($date), $title, $reference, $passage, $commentary, $questions[0] ?? '', $questions[1] ?? '', $youtube, now()]);
    json_out(['qt' => find_qt($date)]);
}

/**
 * Set the dates passages open on, all or nothing. $moves (from => to): openings that haven't begun
 * anywhere yet change their date, and what members already did there ahead of time in 권별 QT
 * (completions, notes, highlights) goes along. $adds (new date => the passage's original date): one more opening.
 * Moves may take each other's dates, so a whole book can shift by a day.
 */
function schedule_qts(array $moves, array $adds): void
{
    foreach ($moves as $from => $to) {
        // Released anywhere means members may already have notes, check-ins or highlights on it.
        if ($from <= release_frontier()) {
            fail('이미 공개된 QT는 날짜를 바꿀 수 없어요. (공개는 나라마다 현지 시간 00:00에 시작돼요)');
        }
    }
    $targets = array_merge(array_values($moves), array_keys($adds));
    if ($targets && min($targets) < today()) {
        fail('오늘 이후 날짜로만 정할 수 있어요.');
    }
    if (count(array_unique($targets)) !== count($targets)) {
        fail('같은 날짜에 두 편을 공개할 수 없어요.');
    }
    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    $stop = function (string $why, int $status = 400) use ($db): never {
        $db->exec('ROLLBACK');
        fail($why, $status);
    };
    try {
        foreach ([...array_keys($moves), ...array_values($adds)] as $date) {
            if (find_qt($date) === null) {
                $stop('공개일을 정할 QT가 없어요.', 404);
            }
        }
        $taken = array_values(array_filter($targets, fn ($d) => !isset($moves[$d]) && find_qt($d) !== null));
        sort($taken);
        if (count($taken) === 1) {
            $qt = find_qt($taken[0]);
            $stop("{$taken[0]}에는 이미 QT가 있어요 (" . trim("{$qt['reference']} {$qt['title']}") . '). 다른 날짜를 골라 주세요.', 409);
        } elseif ($taken) {
            $stop('이미 QT가 있는 날짜가 있어요: ' . implode(', ', array_slice($taken, 0, 5))
                . (count($taken) > 5 ? ' 외 ' . (count($taken) - 5) . '일' : '') . '. 다른 날짜를 골라 주세요.', 409);
        }
        // Each table goes through a stand-in key first, as one move's new date may be another's old one.
        // OR REPLACE: a QT once deleted from the new date may have left records there.
        $sets = array_map(fn ($sql) => $db->prepare($sql), [
            'UPDATE qt_days SET date = ? WHERE date = ?',
            'UPDATE qt_days SET source_date = ? WHERE source_date = ?',
            'UPDATE OR REPLACE plan_checks SET date = ? WHERE date = ?',
            'UPDATE OR REPLACE highlights SET date = ? WHERE date = ?',
            'UPDATE notes SET date = ? WHERE date = ?',
            'UPDATE youtube_clicks SET qt_date = ? WHERE qt_date = ?',
        ]);
        foreach ($sets as $set) {
            foreach ($moves as $from => $to) {
                $set->execute(["moving {$from}", $from]);
            }
            foreach ($moves as $from => $to) {
                $set->execute([$to, "moving {$from}"]);
            }
        }
        $touch = $db->prepare('UPDATE qt_days SET updated_at = ? WHERE date = ?');
        foreach ($moves as $to) {
            $touch->execute([now(), $to]);
        }
        $add = $db->prepare('INSERT INTO qt_days (date, source_date, updated_at) VALUES (?, ?, ?)');
        foreach ($adds as $date => $source) {
            $add->execute([$date, $moves[$source] ?? $source, now()]);
        }
        // The original is always a passage's first opening.
        $early = $db->prepare('SELECT EXISTS (SELECT 1 FROM qt_days WHERE source_date >= date AND (date = :d OR source_date = :d))');
        foreach ($targets as $date) {
            $early->execute([':d' => $date]);
            if ($early->fetchColumn()) {
                $stop('다시 공개하는 날짜는 그 본문의 첫 공개일보다 뒤여야 해요.');
            }
        }
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->exec('ROLLBACK');
        }
        throw $e;
    }
}

/** Change the date one QT opens on. */
function route_qt_move(): void
{
    require_admin();
    $from = date_param(input()['from'] ?? null);
    $to = date_param(input()['to'] ?? null);
    if ($from === $to) {
        fail('지금과 같은 날짜예요.');
    }
    schedule_qts([$from => $to], []);
    json_out(['from' => $from, 'to' => $to, 'qt' => find_qt($to)]);
}

/** 공개일 일괄 등록: {moves: [{from, to}], adds: [{date, to}]}, where `date` is any date of the passage to open once more. */
function route_qt_schedule(): void
{
    require_admin();
    $pairs = function (string $key, string $field): array {
        $list = input()[$key] ?? [];
        if (!is_array($list) || count($list) > REOPEN_MAX) {
            fail('날짜 목록이 올바르지 않습니다.');
        }
        return array_map(function ($p) use ($field) {
            if (!is_array($p) || !is_string($p[$field] ?? null) || !is_string($p['to'] ?? null)) {
                fail('날짜 목록이 올바르지 않습니다.');
            }
            return [date_param($p[$field]), date_param($p['to'])];
        }, array_values($list));
    };
    $moveList = $pairs('moves', 'from');
    $addList = $pairs('adds', 'date');
    $moves = array_column($moveList, 1, 0);
    $adds = array_map('qt_source', array_column($addList, 0, 1));
    if (!$moves && !$adds) {
        fail('바뀐 날짜가 없어요.');
    }
    if (count($moves) !== count($moveList) || count($adds) !== count($addList)) {
        fail('같은 날짜가 두 번 들어 있어요.');
    }
    schedule_qts($moves, $adds);
    json_out(['moved' => count($moves), 'added' => count($adds)]);
}

/** Members' records on one passage (all the dates it opens on), so the editor can warn before an edit that would disturb them. */
function route_qt_usage(): void
{
    require_admin();
    $dates = qt_open_dates(qt_source(date_param($_GET['date'] ?? null)));
    $in = implode(',', array_fill(0, count($dates), '?')) ?: 'NULL';
    $count = function (string $sql) use ($dates, $in): int {
        $st = db()->prepare("{$sql} WHERE date IN ({$in})");
        $st->execute($dates);
        return (int) $st->fetchColumn();
    };
    $st = db()->prepare("SELECT DISTINCT line FROM highlights WHERE date IN ({$in}) ORDER BY line");
    $st->execute($dates);
    json_out([
        'dates' => $dates,
        'checks' => $count('SELECT COUNT(DISTINCT user_id) FROM checks'),
        'plan_checks' => $count('SELECT COUNT(DISTINCT user_id) FROM plan_checks'),
        'highlighters' => $count('SELECT COUNT(DISTINCT user_id) FROM highlights'),
        'notes' => $count('SELECT COUNT(*) FROM notes'),
        'highlight_lines' => array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN)),
    ]);
}

function route_qt_delete(): void
{
    require_admin();
    $date = date_param(input()['date'] ?? null);
    if (qt_source($date) !== $date) {
        fail('다시 공개한 날짜예요. 권별 QT의 "공개 일정"에서 취소해 주세요.');
    }
    if (count(qt_open_dates($date)) > 1) {
        fail('다른 날짜에 다시 공개한 본문이라 삭제할 수 없어요. 다시 공개한 날짜가 있으면 원본이 있어야 해요.');
    }
    db()->prepare('DELETE FROM qt_days WHERE date = ?')->execute([$date]);
    json_out(['qt' => null]);
}

const REOPEN_MAX = 200;

/** A list of dates from the request body. */
function dates_in(string $key): array
{
    $list = input()[$key] ?? null;
    if (!is_array($list) || !$list || count($list) > REOPEN_MAX) {
        fail('날짜 목록이 올바르지 않습니다.');
    }
    return array_values(array_unique(array_map('date_param', $list)));
}

/** 다시 공개: open passages once more, one a day from `start`, in the order given. */
function route_qt_reopen(): void
{
    require_admin();
    $sources = array_values(array_unique(array_map('qt_source', dates_in('dates'))));
    $start = date_param(input()['start'] ?? null);
    $adds = [];
    foreach ($sources as $i => $source) {
        $adds[date('Y-m-d', strtotime("{$start} +{$i} days"))] = $source;
    }
    schedule_qts([], $adds);
    json_out(['dates' => array_keys($adds)]);
}

/** Take back 다시 공개 dates that haven't opened anywhere yet. The passage and its other dates stay. */
function route_qt_reopen_cancel(): void
{
    require_admin();
    $dates = dates_in('dates');
    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $used = $db->prepare('SELECT EXISTS (SELECT 1 FROM notes WHERE date = :d) OR EXISTS (SELECT 1 FROM plan_checks WHERE date = :d)
            OR EXISTS (SELECT 1 FROM highlights WHERE date = :d)');
        $del = $db->prepare('DELETE FROM qt_days WHERE date = ? AND source_date IS NOT NULL');
        foreach ($dates as $date) {
            $why = null;
            if (qt_source($date) === $date) {
                $why = "{$date}은(는) 다시 공개한 날짜가 아니에요.";
            } elseif ($date <= release_frontier()) {
                $why = "{$date}은(는) 이미 공개되어 취소할 수 없어요. (공개는 나라마다 현지 시간 00:00에 시작돼요)";
            } else {
                $used->execute([':d' => $date]);
                if ($used->fetchColumn()) {
                    $why = "{$date}에는 회원이 미리 남긴 기록이 있어 취소할 수 없어요. 공개일 변경은 할 수 있어요.";
                }
            }
            if ($why !== null) {
                $db->exec('ROLLBACK');
                fail($why);
            }
            $del->execute([$date]);
        }
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        if ($db->inTransaction()) {
            $db->exec('ROLLBACK');
        }
        throw $e;
    }
    json_out(['dates' => $dates]);
}

// ---------- YouTube ----------

/**
 * Accepts watch / youtu.be / embed / shorts / live links and returns a canonical
 * https://www.youtube.com/watch?v=ID[&t=Ns] URL ('' when empty).
 */
function normalize_youtube_url(string $url): string
{
    if ($url === '') {
        return '';
    }
    if (!preg_match('~^https?://~i', $url)) {
        $url = 'https://' . $url;
    }
    $parts = parse_url($url);
    $host = strtolower($parts['host'] ?? '');
    $path = $parts['path'] ?? '';
    parse_str($parts['query'] ?? '', $query);
    $id = null;
    if ($host === 'youtu.be') {
        $id = explode('/', trim($path, '/'))[0] ?? null;
    } elseif (preg_match('/(^|\.)youtube(-nocookie)?\.com$/', $host)) {
        if ($path === '/watch') {
            $id = $query['v'] ?? null;
        } elseif (preg_match('~^/(embed|shorts|live|v)/([^/?#]+)~', $path, $m)) {
            $id = $m[2];
        }
    }
    if (!is_string($id) || !preg_match('/^[A-Za-z0-9_-]{11}$/', $id)) {
        fail('유튜브 영상 링크를 확인해 주세요. (예: https://youtu.be/영상ID)');
    }
    $t = $query['t'] ?? $query['start'] ?? '';
    $seconds = 0;
    if (is_string($t) && preg_match('/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/', $t, $m) && $t !== '') {
        $seconds = (int) ($m[1] ?? 0) * 3600 + (int) ($m[2] ?? 0) * 60 + (int) ($m[3] ?? 0);
    }
    return 'https://www.youtube.com/watch?v=' . $id . ($seconds > 0 ? "&t={$seconds}s" : '');
}

/** 성탄 묵상: on these local dates 오늘 QT also invites everyone to this chapter of 마태복음 (권별 QT). */
const CHRISTMAS_QT = ['2026-12-24' => 1, '2026-12-25' => 2];

/** Today's (viewer's local date) Christmas chapter and where it sits in 권별 QT, or null. */
function christmas_qt(): ?array
{
    $date = today();
    $chapter = CHRISTMAS_QT[$date] ?? null;
    if ($chapter === null) {
        return null;
    }
    $st = db()->prepare('SELECT date, reference, title FROM qt_days WHERE reference = ? OR reference LIKE ? ORDER BY date LIMIT 1');
    $st->execute(["마태복음 {$chapter}장", "마태복음 {$chapter}:%"]);
    $r = $st->fetch();
    return $r ? ['date' => $date, 'chapter' => $chapter, 'plan_date' => $r['date'], 'reference' => $r['reference'], 'title' => $r['title']] : null;
}

/** Played in the same player once a QT's 말씀 video ends (admin › YouTube); '' = off. */
const MUSIC_DEFAULT_URL = 'https://www.youtube.com/watch?v=1RBqJP3gV04';

function music_url(): string
{
    $v = setting_get('music_url', "\0");
    return $v === "\0" ? MUSIC_DEFAULT_URL : $v; // never set yet: the first pick
}

/** Plays while a member is in a 공동체 기도 방 (admin › YouTube); '' = none. */
function prayer_music_url(): string
{
    return setting_get('prayer_music_url');
}

/** Admin: change (or clear, to turn off) the music after each 말씀 video, or with `for: prayer` the 기도 방's. */
function route_admin_music_set(): void
{
    require_admin();
    $url = normalize_youtube_url(text_in('url', 500, '유튜브 링크'));
    setting_set((input()['for'] ?? '') === 'prayer' ? 'prayer_music_url' : 'music_url', $url);
    json_out(['music_url' => music_url(), 'prayer_music_url' => prayer_music_url()]);
}

// ---------- highlights ----------

/** Non-empty passage lines, matching how the client numbers them. */
function passage_lines(string $passage): array
{
    return array_values(array_filter(
        array_map('trim', explode("\n", $passage)),
        fn ($l) => $l !== ''
    ));
}

function route_highlight_toggle(): void
{
    $u = require_user();
    $date = date_param(input()['date'] ?? null);
    $line = input()['line'] ?? null;
    if (!is_int($line) || $line < 0) {
        fail('구절을 선택해 주세요.');
    }
    // 권별 QT (plan): members may read, and so mark, any entered QT, as route_day allows.
    $qt = !empty(input()['plan']) || can_view_date($date, $u) ? find_qt($date) : null;
    $lines = $qt === null ? [] : passage_lines($qt['passage']);
    if (!isset($lines[$line])) {
        fail('구절을 찾을 수 없습니다.', 404);
    }
    // Verse number with or without a separator: "1 본문", "1.본문", "1본문".
    $verse = preg_match('/^(\d{1,3})(?:[.:)]\s*|\s+|(?=[^\d\s]))(.+)$/u', $lines[$line], $m) === 1 ? $m[1] : '';
    $text = $verse === '' ? $lines[$line] : $m[2];
    $db = db();
    $st = $db->prepare('SELECT text FROM highlights WHERE user_id = ? AND date = ? AND line = ?');
    $st->execute([$u['id'], $date, $line]);
    $existing = $st->fetchColumn();
    // Same verse text -> toggle off. Missing, or stale after the passage was edited -> (re)highlight.
    $added = $existing !== $text;
    if ($added) {
        $db->prepare('INSERT OR REPLACE INTO highlights (user_id, date, line, verse, text, reference, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$u['id'], $date, $line, $verse, $text, $qt['reference'], now()]);
    } else {
        $db->prepare('DELETE FROM highlights WHERE user_id = ? AND date = ? AND line = ?')->execute([$u['id'], $date, $line]);
    }
    json_out(['date' => $date, 'added' => $added, 'highlights' => day_highlights((int) $u['id'], $date)]);
}

function route_highlight_delete(): void
{
    $u = require_user();
    $st = db()->prepare('DELETE FROM highlights WHERE id = ? AND user_id = ?');
    $st->execute([(int) (input()['id'] ?? 0), $u['id']]);
    if ($st->rowCount() === 0) {
        fail('하이라이트를 찾을 수 없습니다.', 404);
    }
    json_out(['ok' => true]);
}

function route_my_highlights(): void
{
    $u = require_user();
    $offset = max(0, (int) ($_GET['offset'] ?? 0));
    $limit = 20;
    // Newest highlighted first; 내 기록 shows them as cards, 20 more as the member scrolls.
    $st = db()->prepare(<<<'SQL'
        SELECT h.id, h.date, h.line, h.verse, h.text, h.reference, h.created_at, q.title
        FROM highlights h LEFT JOIN qt_view q ON q.date = h.date
        WHERE h.user_id = ?
        ORDER BY h.created_at DESC, h.id DESC
        LIMIT ? OFFSET ?
        SQL);
    $st->execute([$u['id'], $limit + 1, $offset]);
    $rows = $st->fetchAll();
    $cnt = db()->prepare('SELECT COUNT(*) FROM highlights WHERE user_id = ?');
    $cnt->execute([$u['id']]);
    json_out([
        'highlights' => array_map(fn ($h) => ['id' => (int) $h['id'], 'line' => (int) $h['line']] + $h, array_slice($rows, 0, $limit)),
        'has_more' => count($rows) > $limit,
        'total' => (int) $cnt->fetchColumn(),
    ]);
}

// ---------- moderation ----------

function route_admin_note_share(): void
{
    $admin = require_admin();
    $in = input();
    $id = (int) ($in['id'] ?? 0);
    $level = SHARE_LEVELS[is_string($in['share'] ?? null) ? $in['share'] : ''] ?? fail('공유 범위가 올바르지 않습니다.');
    $st = db()->prepare('SELECT id, user_id, date, is_public FROM notes WHERE id = ?');
    $st->execute([$id]);
    $note = $st->fetch();
    $own = $note && (int) $note['user_id'] === (int) $admin['id'];
    // Someone's private note, or one of a group the admin isn't in, looks the same as none at all.
    if (!$note || (!$own && shared_note_owner($id, (int) $admin['id']) === null)) {
        fail('공유 중인 기록을 찾을 수 없습니다. 작성자가 공유를 바꾸었을 수 있어요.', 404);
    }
    $owner = (int) $note['user_id'];
    $was = (int) $note['is_public'];
    if ($level === SHARE_GROUP && $was !== SHARE_GROUP && !user_groups($owner)) {
        fail('작성자가 속한 공동체가 없어 공동체 공유로 바꿀 수 없어요.');
    }
    // updated_at stays: the writer's words haven't changed.
    db()->prepare('UPDATE notes SET is_public = ? WHERE id = ?')->execute([$level, $id]);
    set_note_groups($id, $owner, $level, $was);
    json_out(day_payload($note['date'], $admin) + ['share_cheer' => $own ? share_cheer($owner, $level, $was) : 0]);
}

// ---------- account ----------

/** 계정 관리 > 언어: the language of menus and buttons (assets/i18n.js), kept for every device. */
function route_account_lang(): void
{
    $u = require_user();
    $lang = input()['lang'] ?? '';
    if (!in_array($lang, ['ko', 'en', 'de'], true)) {
        fail('언어가 올바르지 않습니다.');
    }
    db()->prepare('UPDATE users SET lang = ? WHERE id = ?')->execute([$lang, $u['id']]);
    json_out(['user' => public_user($u)]);
}

function name_in(): string
{
    $name = preg_replace('/\s+/u', ' ', text_in('name', 30, '이름'));
    if ($name === '') {
        fail('이름을 입력해 주세요.');
    }
    return $name;
}

function email_in(): string
{
    $email = strtolower(text_in('email', 254, '이메일'));
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        fail('올바른 이메일 주소를 입력해 주세요.');
    }
    return $email;
}

/** Change an account's sign-in email; refuses one another account already uses. */
function change_email(int $uid, string $email): void
{
    $st = db()->prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?');
    $st->execute([$email, $uid]);
    if ($st->fetchColumn()) {
        fail('이미 다른 계정에서 사용 중인 이메일입니다.', 409);
    }
    try {
        db()->prepare('UPDATE users SET email = ? WHERE id = ?')->execute([$email, $uid]);
    } catch (PDOException $e) {
        if ($e->getCode() === '23000') { // lost a race with another signup/change
            fail('이미 다른 계정에서 사용 중인 이메일입니다.', 409);
        }
        throw $e;
    }
}

function check_new_password(mixed $password): void
{
    if (!is_string($password) || mb_strlen($password) < 8) {
        fail('비밀번호는 8자 이상이어야 합니다.');
    }
    if (strlen($password) > 200) {
        fail('비밀번호가 너무 깁니다.');
    }
}

/** Store a new password and sign out every session of the account (but keep this one if given). */
function set_password(int $uid, string $password, bool $temporary): int
{
    db()->prepare('UPDATE users SET password_hash = ?, must_change_password = ?, token_version = token_version + 1,
        temp_password_hash = NULL, temp_password_expires = NULL WHERE id = ?')
        ->execute([password_hash($password, PASSWORD_DEFAULT), $temporary ? 1 : 0, $uid]);
    $st = db()->prepare('SELECT token_version FROM users WHERE id = ?');
    $st->execute([$uid]);
    return (int) $st->fetchColumn();
}

function route_account_update(): void
{
    $u = require_user();
    $name = name_in();
    db()->prepare('UPDATE users SET name = ? WHERE id = ?')->execute([$name, $u['id']]);
    json_out(['user' => public_user(['name' => $name] + $u)]);
}

function route_account_password(): void
{
    $u = require_user();
    $in = input();
    $current = $in['current_password'] ?? '';
    $new = $in['new_password'] ?? '';
    $st = db()->prepare('SELECT password_hash FROM users WHERE id = ?');
    $st->execute([$u['id']]);
    $hash = (string) $st->fetchColumn();
    $st->closeCursor(); // as in route_login()
    if (!is_string($current) || !password_verify($current, $hash)) {
        fail('현재 비밀번호가 올바르지 않습니다.');
    }
    check_new_password($new);
    if ($new === $current) {
        fail('새 비밀번호가 현재 비밀번호와 같아요.');
    }
    // Other devices are signed out; this one stays signed in under the new version.
    sign_in((int) $u['id'], set_password((int) $u['id'], $new, false));
    json_out(['ok' => true]);
}

function route_account_email(): void
{
    $u = require_user();
    $current = input()['current_password'] ?? '';
    $st = db()->prepare('SELECT password_hash FROM users WHERE id = ?');
    $st->execute([$u['id']]);
    if (!is_string($current) || !password_verify($current, (string) $st->fetchColumn())) {
        fail('현재 비밀번호가 올바르지 않습니다.');
    }
    $email = email_in();
    if ($email === strtolower($u['email'])) {
        fail('지금 쓰고 있는 이메일과 같아요.');
    }
    change_email((int) $u['id'], $email);
    json_out(['user' => public_user(['email' => $email] + $u)]);
}

// ---------- member management (admin) ----------

function route_admin_members(): void
{
    require_admin();
    $rows = db()->query(<<<'SQL'
        SELECT u.id, u.name, u.email, u.is_admin, u.must_change_password, u.created_at, u.last_login_at, u.last_seen_at,
            (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id) AS notes,
            (SELECT group_concat(g.name, ', ') FROM group_members m JOIN member_groups g ON g.id = m.group_id WHERE m.user_id = u.id) AS groups
        FROM users u
        ORDER BY u.is_admin DESC, u.created_at DESC
        SQL)->fetchAll();
    json_out(['members' => array_map(fn ($r) => [
        'id' => (int) $r['id'],
        'is_admin' => (bool) $r['is_admin'],
        'must_change_password' => (bool) $r['must_change_password'],
        'notes' => (int) $r['notes'],
    ] + $r, $rows)]);
}

/** Another account (never your own: use the account dialog for that). */
function member_target(array $admin): array
{
    $id = (int) (input()['id'] ?? 0);
    $st = db()->prepare('SELECT id, name, email, is_admin FROM users WHERE id = ?');
    $st->execute([$id]);
    $m = $st->fetch() ?: fail('회원을 찾을 수 없습니다.', 404);
    if ((int) $m['id'] === (int) $admin['id']) {
        fail('내 계정은 "내 계정" 메뉴에서 변경해 주세요.');
    }
    return $m;
}

function route_admin_member_update(): void
{
    $m = member_target(require_admin());
    $in = input();
    $name = array_key_exists('name', $in) ? name_in() : null;
    $email = array_key_exists('email', $in) ? email_in() : null;
    // First: an email already in use refuses the whole change.
    if ($email !== null && $email !== strtolower($m['email'])) {
        change_email((int) $m['id'], $email);
    }
    if ($name !== null) {
        db()->prepare('UPDATE users SET name = ? WHERE id = ?')->execute([$name, $m['id']]);
    }
    if (array_key_exists('is_admin', $in)) {
        db()->prepare('UPDATE users SET is_admin = ? WHERE id = ?')->execute([empty($in['is_admin']) ? 0 : 1, $m['id']]);
    }
    json_out(['ok' => true]);
}

/** 10 characters from an alphabet without look-alikes (0/O, 1/l/I). */
function make_temp_password(): string
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    $temp = '';
    for ($i = 0; $i < 10; $i++) {
        $temp .= $alphabet[random_int(0, strlen($alphabet) - 1)];
    }
    return $temp;
}

// ---------- forgot password (temporary password by email) ----------

const MAIL_FROM = 'admin@bibleqt.org';
const MAIL_FROM_NAME = 'BibleQT';
const TEMP_PASSWORD_TTL = 3600;       // emailed temporary password is valid for 1 hour
const RESET_EMAIL_COOLDOWN = 120;     // at most one mail per address every 2 minutes
const RESET_EMAIL_DAILY = 5;          // and 5 per address per day
const RESET_IP_HOURLY = 10;           // requests per browser IP per hour

/** Public URL of this instance (production root or a staging sub-path). */
function site_url(): string
{
    $base = trim(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php', 2), '/');
    $host = preg_match('/^[A-Za-z0-9.-]+(:\d+)?$/', $_SERVER['HTTP_HOST'] ?? '') ? $_SERVER['HTTP_HOST'] : 'bibleqt.org';
    return 'https://' . $host . '/' . ($base === '' ? '' : $base . '/');
}

/**
 * Plain-text UTF-8 mail from admin@bibleqt.org through the host's sendmail (qmail).
 * The domain's SPF record authorises this server. A staging copy also writes each
 * message to data/mail-outbox-<instance>.log and only really sends to @bibleqt.org.
 */
/** $replyTo: where a reply goes (a checked address; otherwise MAIL_FROM). */
function send_mail(string $to, string $subject, string $body, ?string $replyTo = null, ?string $html = null, array $extraHeaders = []): bool
{
    foreach ($extraHeaders as $hdr) {
        if (!is_string($hdr) || preg_match('/[\r\n]/', $hdr) || !preg_match('/^[A-Za-z-]+: [\x20-\x7E]+$/', $hdr)) {
            return false; // ASCII "Name: value" only, one line each
        }
    }
    if (!filter_var($to, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $to)) {
        return false;
    }
    if ($replyTo === null || !filter_var($replyTo, FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n]/', $replyTo)) {
        $replyTo = MAIL_FROM;
    }
    $headers = implode("\r\n", [
        'From: ' . MAIL_FROM_NAME . ' <' . MAIL_FROM . '>',
        'Reply-To: ' . $replyTo,
        'Date: ' . date('r'),
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@bibleqt.org>',
        'MIME-Version: 1.0',
        ...$extraHeaders,
    ]);
    if ($html === null) {
        $headers .= "\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64";
        $payload = chunk_split(base64_encode($body));
    } else {
        // Text and HTML versions of the same message; mail apps show the richest they can.
        $boundary = 'bqt-' . bin2hex(random_bytes(10));
        $headers .= "\r\nContent-Type: multipart/alternative; boundary=\"$boundary\"";
        $part = fn (string $type, string $content) => "--$boundary\r\nContent-Type: $type; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($content));
        $payload = $part('text/plain', $body) . $part('text/html', $html) . "--$boundary--\r\n";
    }
    $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    if (instance_suffix() !== '') {
        file_put_contents(data_dir() . '/mail-outbox' . instance_suffix() . '.log',
            json_encode(['at' => now(), 'to' => $to, 'subject' => $subject, 'body' => $body], JSON_UNESCAPED_UNICODE) . "\n",
            FILE_APPEND | LOCK_EX);
        if ($html !== null) {
            file_put_contents(data_dir() . '/mail-outbox' . instance_suffix() . '-last.html', $html, LOCK_EX);
        }
        if (!str_ends_with(strtolower($to), '@bibleqt.org') && !staging_mail_allowed($to)) {
            return true;
        }
    }
    return mail($to, $encodedSubject, $payload, $headers, '-f' . MAIL_FROM);
}

/**
 * Staging only: extra real recipients, one address per line in
 * data/mail-allow-<instance>.txt (kept on the server, not in the repo).
 */
function staging_mail_allowed(string $to): bool
{
    $file = data_dir() . '/mail-allow' . instance_suffix() . '.txt';
    if (!is_file($file)) {
        return false;
    }
    $list = array_map(fn ($l) => strtolower(trim($l)), file($file, FILE_IGNORE_NEW_LINES) ?: []);
    return in_array(strtolower($to), $list, true);
}

function route_password_forgot(): void
{
    $email = email_in();
    $db = db();
    $now = time();
    $db->prepare('DELETE FROM password_reset_requests WHERE at < ?')->execute([$now - 86400]);
    $ip = ip_hash();
    $count = function (string $sql, array $p) use ($db): int {
        $st = $db->prepare($sql);
        $st->execute($p);
        return (int) $st->fetchColumn();
    };
    if ($count('SELECT COUNT(*) FROM password_reset_requests WHERE ip = ? AND at > ?', [$ip, $now - 3600]) >= RESET_IP_HOURLY) {
        fail('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.', 429);
    }
    $recent = $count('SELECT COUNT(*) FROM password_reset_requests WHERE email = ? AND at > ?', [$email, $now - RESET_EMAIL_COOLDOWN]);
    $today = $count('SELECT COUNT(*) FROM password_reset_requests WHERE email = ?', [$email]);
    $db->prepare('INSERT INTO password_reset_requests (email, ip, at) VALUES (?, ?, ?)')->execute([$email, $ip, $now]);

    // The same answer whether or not the address is registered.
    $answer = ['ok' => true, 'ttl_minutes' => intdiv(TEMP_PASSWORD_TTL, 60)];
    if ($recent > 0 || $today >= RESET_EMAIL_DAILY) {
        json_out($answer);
    }
    $st = $db->prepare('SELECT id, name, email FROM users WHERE email = ?');
    $st->execute([$email]);
    $u = $st->fetch();
    $st->closeCursor(); // as in route_login()
    if (!$u) {
        json_out($answer);
    }

    $temp = make_temp_password();
    $expires = $now + TEMP_PASSWORD_TTL;
    $db->prepare('UPDATE users SET temp_password_hash = ?, temp_password_expires = ? WHERE id = ?')
        ->execute([password_hash($temp, PASSWORD_DEFAULT), $expires, $u['id']]);
    $until = date('n월 j일 H:i', $expires);
    $minutes = intdiv(TEMP_PASSWORD_TTL, 60);
    $site = site_url();
    $body = <<<TXT
        {$u['name']}님, 안녕하세요.
        BibleQT에서 비밀번호 찾기를 요청하셔서 임시 비밀번호를 보내 드립니다.

        임시 비밀번호: {$temp}

        · 이 임시 비밀번호는 {$until}(한국 시간)까지 {$minutes}분 동안 쓸 수 있어요.
        · 로그인하면 바로 새 비밀번호로 바꾸도록 안내해 드려요.
        · 비밀번호 찾기를 요청하지 않으셨다면 이 메일은 무시하셔도 됩니다.
          기존 비밀번호는 그대로 쓸 수 있어요.

        로그인하기: {$site}

        BibleQT 드림
        TXT;
    if (!send_mail($u['email'], '[BibleQT] 임시 비밀번호 안내', $body)) {
        $db->prepare('UPDATE users SET temp_password_hash = NULL, temp_password_expires = NULL WHERE id = ?')->execute([$u['id']]);
        error_log('BibleQT: temporary password mail failed for user ' . $u['id']);
        fail('메일을 보내지 못했어요. 잠시 후 다시 시도하거나 관리자에게 문의해 주세요.', 502);
    }
    json_out($answer);
}

/** Issue a one-time temporary password; the member must change it after signing in. */
function route_admin_member_reset_password(): void
{
    $m = member_target(require_admin());
    $temp = make_temp_password();
    set_password((int) $m['id'], $temp, true);
    db()->prepare('DELETE FROM login_failures WHERE email = ?')->execute([strtolower($m['email'])]);
    json_out(['temp_password' => $temp, 'email' => $m['email']]);
}

function route_admin_member_delete(): void
{
    $m = member_target(require_admin());
    if ((input()['confirm'] ?? '') !== $m['email']) {
        fail('확인용 이메일이 일치하지 않습니다.');
    }
    // Notes, checks, highlights and hearts cascade; anonymous visit logs keep no link to the account.
    $db = db();
    $db->exec('BEGIN IMMEDIATE');
    try {
        $db->prepare('INSERT OR IGNORE INTO retired_user_ids (id) VALUES (?)')->execute([$m['id']]);
        $db->prepare('DELETE FROM users WHERE id = ?')->execute([$m['id']]);
        $db->exec('COMMIT');
    } catch (Throwable $e) {
        $db->exec('ROLLBACK');
        throw $e;
    }
    json_out(['ok' => true]);
}

// ---------- likes ----------

/** Heart (or un-heart) someone else's shared note. */
function route_note_like(): void
{
    $u = require_user();
    $id = (int) (input()['id'] ?? 0);
    $owner = shared_note_owner($id, (int) $u['id']);
    if ($owner === null) {
        fail('공유 중인 기록을 찾을 수 없습니다.', 404);
    }
    if ($owner === (int) $u['id']) {
        fail('내 기록에는 좋아요를 누를 수 없어요.');
    }
    $admin = !empty($u['is_admin']);
    if (!empty(input()['liked'])) {
        // A member gives one heart per note; an admin adds one more with every tap, and
        // each one reaches the writer as a new heart.
        $ins = db()->prepare('INSERT INTO note_likes (note_id, user_id, created_at) SELECT ?, ?, ?'
            . ($admin ? '' : ' WHERE NOT EXISTS (SELECT 1 FROM note_likes WHERE note_id = ? AND user_id = ?)'));
        $ins->execute($admin ? [$id, $u['id'], now()] : [$id, $u['id'], now(), $id, $u['id']]);
        if ($ins->rowCount() > 0) {
            push_note_liked($id, $u);
        }
    } else {
        db()->prepare('DELETE FROM note_likes WHERE note_id = ? AND user_id = ?')->execute([$id, $u['id']]);
    }
    $st = db()->prepare('SELECT COUNT(*) FROM note_likes WHERE note_id = ?');
    $st->execute([$id]);
    $count = (int) $st->fetchColumn();
    $st = db()->prepare('SELECT COUNT(*) FROM note_likes WHERE note_id = ? AND user_id = ?');
    $st->execute([$id, $u['id']]);
    $mine = (int) $st->fetchColumn();
    json_out(['id' => $id, 'like_count' => $count, 'liked' => $mine > 0, 'my_likes' => $mine]);
}

// ---------- comments ----------

/** A note this member can comment on: a shared one they can see (any date, 권별 QT ahead of 오늘 QT too). Returns its id. */
function commentable_note(int $id, array $u): int
{
    if (shared_note_owner($id, (int) $u['id']) === null) {
        fail('공유 중인 나눔을 찾을 수 없습니다. 공유가 해제되었거나 삭제되었을 수 있어요.', 404);
    }
    return $id;
}

/** Comment on a shared note (anyone signed in, the note's writer included). */
function route_comment_save(): void
{
    $u = require_user();
    rate_limit('comment', 'u' . $u['id'], 30, 600, '댓글을 너무 많이 달았어요. 잠시 후 다시 시도해 주세요.');
    $noteId = commentable_note((int) (input()['note_id'] ?? 0), $u);
    $body = text_in('body', COMMENT_MAX, '댓글');
    if ($body === '') {
        fail('댓글 내용을 입력해 주세요.');
    }
    db()->prepare('INSERT INTO note_comments (note_id, user_id, body, created_at) VALUES (?, ?, ?, ?)')
        ->execute([$noteId, $u['id'], $body, now()]);
    push_note_commented($noteId, $u, $body);
    json_out(['note_id' => $noteId, 'comments' => note_comments([$noteId], $u)[$noteId] ?? []]);
}

/** The commenter, the note's writer or an admin removes a comment. */
function route_comment_delete(): void
{
    $u = require_user();
    $st = db()->prepare('SELECT c.note_id, c.user_id, n.user_id AS note_user FROM note_comments c JOIN notes n ON n.id = c.note_id WHERE c.id = ?');
    $st->execute([(int) (input()['id'] ?? 0)]);
    $c = $st->fetch();
    if (!$c) {
        fail('댓글을 찾을 수 없습니다. 이미 삭제되었을 수 있어요.', 404);
    }
    $uid = (int) $u['id'];
    if ((int) $c['user_id'] !== $uid && (int) $c['note_user'] !== $uid && !$u['is_admin']) {
        fail('이 댓글을 삭제할 수 없어요.', 403);
    }
    db()->prepare('DELETE FROM note_comments WHERE id = ?')->execute([(int) (input()['id'] ?? 0)]);
    $noteId = (int) $c['note_id'];
    // Someone who can no longer see the note may still take back their comment, not read the rest.
    $sees = shared_note_owner($noteId, $uid) !== null;
    json_out(['note_id' => $noteId, 'comments' => $sees ? note_comments([$noteId], $u)[$noteId] ?? [] : []]);
}

/** Heart (or un-heart) someone else's comment on a shared note. */
function route_comment_like(): void
{
    $u = require_user();
    $id = (int) (input()['id'] ?? 0);
    $st = db()->prepare('SELECT note_id, user_id FROM note_comments WHERE id = ?');
    $st->execute([$id]);
    $c = $st->fetch();
    if (!$c) {
        fail('댓글을 찾을 수 없습니다. 삭제되었을 수 있어요.', 404);
    }
    commentable_note((int) $c['note_id'], $u);
    if ((int) $c['user_id'] === (int) $u['id']) {
        fail('내 댓글에는 좋아요를 누를 수 없어요.');
    }
    if (!empty(input()['liked'])) {
        db()->prepare('INSERT OR IGNORE INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)')
            ->execute([$id, $u['id'], now()]);
    } else {
        db()->prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?')->execute([$id, $u['id']]);
    }
    $st = db()->prepare('SELECT COUNT(*), EXISTS (SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?) FROM comment_likes WHERE comment_id = ?');
    $st->execute([$id, $u['id'], $id]);
    [$count, $liked] = $st->fetch(PDO::FETCH_NUM);
    json_out(['id' => $id, 'note_id' => (int) $c['note_id'], 'like_count' => (int) $count, 'liked' => (bool) $liked]);
}

/** Comments by others on my shared notes (the ones I can see on screen). */
const RECEIVED_COMMENTS_SQL = <<<'SQL'
    FROM note_comments c
    JOIN notes n ON n.id = c.note_id
    JOIN users u ON u.id = c.user_id
    WHERE n.user_id = :uid AND c.user_id <> :uid AND n.is_public <> 0
    SQL;

/** How many of those came after the newest one the member saw in 내 기록 > 받은 댓글. */
function count_new_comments(int $uid): int
{
    $st = db()->prepare('SELECT COUNT(*) ' . RECEIVED_COMMENTS_SQL
        . ' AND c.id > (SELECT comments_seen_id FROM users WHERE id = :uid)');
    $st->execute([':uid' => $uid]);
    return (int) $st->fetchColumn();
}

/** Hearts on my shared notes given after the newest one I saw in 묵상·감사 기록. */
function count_new_likes(int $uid): int
{
    $st = db()->prepare(<<<'SQL'
        SELECT COUNT(*) FROM note_likes l JOIN notes n ON n.id = l.note_id
        WHERE n.user_id = :uid AND n.is_public <> 0
          AND l.id > (SELECT likes_seen_id FROM users WHERE id = :uid)
        SQL);
    $st->execute([':uid' => $uid]);
    return (int) $st->fetchColumn();
}

/** 내 기록 > 받은 댓글: newest first, `is_new` for ones not seen before. Opening it marks all seen. */
function route_my_comments(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $offset = max(0, (int) ($_GET['offset'] ?? 0));
    $limit = 20;
    $st = db()->prepare('SELECT comments_seen_id FROM users WHERE id = ?');
    $st->execute([$uid]);
    $seen = (int) $st->fetchColumn();
    $st = db()->prepare(
        'SELECT c.id, c.body, c.created_at, u.name AS author, n.id AS note_id, n.date, n.kind, n.created_at AS note_created_at, n.body AS note_body,
            (SELECT reference FROM qt_view q WHERE q.date = n.date) AS reference '
        . RECEIVED_COMMENTS_SQL
        . ' ORDER BY c.created_at DESC, c.id DESC LIMIT :limit OFFSET :offset');
    $st->bindValue(':uid', $uid, PDO::PARAM_INT);
    $st->bindValue(':limit', $limit + 1, PDO::PARAM_INT);
    $st->bindValue(':offset', $offset, PDO::PARAM_INT);
    $st->execute();
    $rows = $st->fetchAll();
    if ($offset === 0 && $rows) {
        // Up to the newest one listed: a comment arriving meanwhile stays new.
        $top = max(array_map(fn ($c) => (int) $c['id'], $rows));
        db()->prepare('UPDATE users SET comments_seen_id = MAX(comments_seen_id, ?) WHERE id = ?')->execute([$top, $uid]);
    }
    json_out([
        'comments' => array_map(fn ($c) => [
            'id' => (int) $c['id'],
            'note_id' => (int) $c['note_id'],
            'note_body' => mb_substr($c['note_body'], 0, 80),
            'is_new' => (int) $c['id'] > $seen,
        ] + $c, array_slice($rows, 0, $limit)),
        'has_more' => count($rows) > $limit,
    ]);
}

// ---------- hosting (disk / traffic) ----------

/** The Cafe24 plan: disk space and daily traffic, in MB (the host doesn't let the app read them). */
const HOSTING_DISK_MB = 1400;
const HOSTING_TRAFFIC_MB = 4000;
/** One browser report can't add more than this (a page plus a long session is far below it). */
const TRAFFIC_REPORT_MAX = 20 * 1024 * 1024;

/** A browser reports how many bytes it downloaded from this site since its last report. */
function route_traffic(): void
{
    if (is_bot_request()) {
        json_out(['ok' => true]);
    }
    $bytes = input()['bytes'] ?? 0;
    if (!is_int($bytes) || $bytes <= 0) {
        json_out(['ok' => true]);
    }
    rate_limit('traffic', ip_hash(), 120, 3600, '요청이 너무 많습니다.');
    db()->prepare(<<<'SQL'
        INSERT INTO traffic_daily (day, bytes, reports) VALUES (?, ?, 1)
        ON CONFLICT (day) DO UPDATE SET bytes = bytes + excluded.bytes, reports = reports + 1
        SQL)->execute([server_today(), min($bytes, TRAFFIC_REPORT_MAX)]);
    json_out(['ok' => true]);
}

/** Disk space a path takes (allocated blocks, as quotas count it), following no links. */
function disk_bytes(string $path): int
{
    if (is_link($path) || !file_exists($path)) {
        return 0;
    }
    $size = fn (string $p) => (($st = @lstat($p)) && $st['blocks'] > 0) ? $st['blocks'] * 512 : (int) @filesize($p);
    if (!is_dir($path)) {
        return $size($path);
    }
    $total = $size($path);
    try {
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($path, FilesystemIterator::SKIP_DOTS),
            RecursiveIteratorIterator::SELF_FIRST,
            RecursiveIteratorIterator::CATCH_GET_CHILD,
        );
        foreach ($it as $f) {
            if (!$f->isLink()) {
                $total += $size($f->getPathname());
            }
        }
    } catch (Throwable $e) {
        // An unreadable folder: count what could be read.
    }
    return $total;
}

/** 관리 > 호스팅: disk used out of the plan, and today's (estimated) traffic out of the daily limit. */
function route_admin_hosting(): void
{
    require_admin();
    $data = data_dir();
    $home = dirname($data);
    $www = realpath($_SERVER['DOCUMENT_ROOT'] ?? '') ?: dirname(__DIR__, 3);
    // The site's own files and their staging copies, the databases, sessions and the rest.
    $parts = [];
    $add = function (string $key, string $label, int $bytes) use (&$parts) {
        $parts[] = ['key' => $key, 'label' => $label, 'bytes' => $bytes];
    };
    $uploads = disk_bytes($www . '/uploads');
    $stage = disk_bytes($www . '/_stage');
    $wwwAll = disk_bytes($www);
    $add('site', '웹사이트 파일', max(0, $wwwAll - $uploads - $stage));
    $add('uploads', '올린 이미지', $uploads);
    $add('stage', '스테이징 사본', $stage);
    $db = 0;
    $stageDb = 0;
    foreach (glob($data . '/bibleqt*.sqlite*') ?: [] as $f) {
        $b = disk_bytes($f);
        if (preg_match('~/bibleqt\.sqlite(-wal|-shm|-journal)?$~', $f)) {
            $db += $b;
        } else {
            $stageDb += $b;
        }
    }
    $add('db', '데이터베이스', $db);
    $add('stage_db', '스테이징 데이터베이스', $stageDb);
    $add('sessions', '로그인 세션', disk_bytes($data . '/sessions'));
    $homeAll = disk_bytes($home);
    $known = array_sum(array_column($parts, 'bytes'));
    $add('other', '기타 (메일 기록·설정 파일 등)', max(0, $homeAll - $known));
    $used = max($homeAll, $known);

    // Traffic: the last 30 days, today included (KST, the day Cafe24's daily limit resets).
    $since = date('Y-m-d', strtotime('-29 days'));
    $st = db()->prepare('SELECT day, bytes, reports FROM traffic_daily WHERE day >= ?');
    $st->execute([$since]);
    $byDay = [];
    foreach ($st->fetchAll() as $r) {
        $byDay[$r['day']] = ['bytes' => (int) $r['bytes'], 'reports' => (int) $r['reports']];
    }
    $daily = [];
    for ($i = 29; $i >= 0; $i--) {
        $d = date('Y-m-d', strtotime("-{$i} days"));
        $daily[] = ['date' => $d] + ($byDay[$d] ?? ['bytes' => 0, 'reports' => 0]);
    }
    $firstDay = db()->query('SELECT MIN(day) FROM traffic_daily')->fetchColumn() ?: null;
    json_out([
        'disk' => ['limit' => HOSTING_DISK_MB * 1024 * 1024, 'used' => $used, 'parts' => $parts],
        'traffic' => [
            'limit' => HOSTING_TRAFFIC_MB * 1024 * 1024,
            'today' => end($daily),
            'daily' => $daily,
            'since' => $firstDay,
        ],
        'instance' => instance_suffix() === '' ? 'production' : 'staging',
    ]);
}

// ---------- statistics ----------

function longest_streak(int $uid): int
{
    $best = 0;
    $run = 0;
    $prev = null;
    foreach (done_days($uid) as $d) {
        $run = ($prev !== null && date('Y-m-d', strtotime($prev . ' +1 day')) === $d) ? $run + 1 : 1;
        $best = max($best, $run);
        $prev = $d;
    }
    return $best;
}

/** Last $n months as YYYY-MM, oldest first, ending with $today's month (default: the server's date). */
function recent_months(int $n, ?string $today = null): array
{
    $first = new DateTimeImmutable(substr($today ?? server_today(), 0, 7) . '-01');
    $out = [];
    for ($i = $n - 1; $i >= 0; $i--) {
        $out[] = $first->modify("-{$i} months")->format('Y-m');
    }
    return $out;
}

/** Activity summary for one user. Counts only - never note contents. */
function user_stats(int $uid): array
{
    $db = db();
    $count = function (string $sql) use ($db, $uid): int {
        $st = $db->prepare($sql);
        $st->execute([$uid]);
        return (int) $st->fetchColumn();
    };
    // The charts: the last 30 days, 20 weeks (from Sunday) and 12 months, today's included.
    // checked = days with a QT done, qts = passages completed, notes = notes written.
    $today = today();
    $back = fn (string $d, int $n) => day_from_number(day_number($d) - $n);
    $weekOf = fn (string $d) => $back($d, (int) date('w', strtotime($d)));
    $zero = ['checked' => 0, 'qts' => 0, 'notes' => 0];
    $charts = [
        'daily' => array_fill_keys(array_map(fn ($i) => $back($today, $i), range(29, 0)), $zero),
        'weekly' => array_fill_keys(array_map(fn ($i) => $back($weekOf($today), 7 * $i), range(19, 0)), $zero),
        'monthly' => array_fill_keys(recent_months(12, $today), $zero),
    ];
    $add = function (string $day, string $what, int $n = 1) use (&$charts, $weekOf): void {
        foreach (['daily' => $day, 'weekly' => $weekOf($day), 'monthly' => substr($day, 0, 7)] as $chart => $key) {
            if (isset($charts[$chart][$key])) {
                $charts[$chart][$key][$what] += $n;
            }
        }
    };
    $doneDays = done_days($uid);
    foreach ($doneDays as $d) {
        $add($d, 'checked');
    }
    $st = $db->prepare('SELECT day, COUNT(*) AS n FROM (' . DONE_SQL . ') GROUP BY day');
    $st->execute([':u' => $uid]);
    foreach ($st->fetchAll() as $r) {
        $add($r['day'], 'qts', (int) $r['n']);
    }
    // Notes by the day they were written (where the member is), not the passage's date.
    $zone = member_zone($uid);
    $st = $db->prepare('SELECT created_at FROM notes WHERE user_id = ?');
    $st->execute([$uid]);
    foreach ($st->fetchAll(PDO::FETCH_COLUMN) as $at) {
        $add(local_day($at, $zone), 'notes');
    }
    return [
        'totals' => [
            'checked_days' => count($doneDays),
            'checked_qts' => $count('SELECT COUNT(*) FROM checks WHERE user_id = ?')
                + $count('SELECT COUNT(*) FROM plan_checks WHERE user_id = ?'),
            'notes' => $count('SELECT COUNT(*) FROM notes WHERE user_id = ?'),
            'meditation' => $count("SELECT COUNT(*) FROM notes WHERE user_id = ? AND kind = 'meditation'"),
            'thanks' => $count("SELECT COUNT(*) FROM notes WHERE user_id = ? AND kind = 'thanks'"),
            'shared' => $count('SELECT COUNT(*) FROM notes WHERE user_id = ? AND is_public <> 0'),
            'highlights' => $count('SELECT COUNT(*) FROM highlights WHERE user_id = ?'),
        ],
        'streak' => streak($uid),
        'longest_streak' => longest_streak($uid),
        'daily' => array_map(fn ($d, $v) => ['date' => $d] + $v, array_keys($charts['daily']), $charts['daily']),
        'weekly' => array_map(fn ($d, $v) => ['from' => $d] + $v, array_keys($charts['weekly']), $charts['weekly']),
        'monthly' => array_map(fn ($ym, $v) => ['ym' => $ym] + $v, array_keys($charts['monthly']), $charts['monthly']),
    ];
}

function route_my_stats(): void
{
    $u = require_user();
    json_out(user_stats((int) $u['id']));
}

/** 통계 달력: my own days. */
function route_my_done_log(): void
{
    $u = require_user();
    done_log((int) $u['id']);
}

/** 회원 상세 달력: member ?id's days. */
function route_admin_done_log(): void
{
    require_admin();
    done_log((int) ($_GET['id'] ?? 0));
}

/** What this member completed on each day of a month (?ym=YYYY-MM), by the day it was actually done. */
function done_log(int $uid): void
{
    $ym = $_GET['ym'] ?? '';
    if (!is_string($ym) || !preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $ym)) {
        fail('월이 올바르지 않습니다.');
    }
    $st = db()->prepare('SELECT d.day, d.date, d.source, COALESCE(NULLIF(q.reference, \'\'), q.title, \'\') AS reference
        FROM (' . DONE_SQL . ') d LEFT JOIN qt_view q ON q.date = d.date
        WHERE d.day LIKE :ym ORDER BY d.day, d.done_at, d.date');
    $st->execute([':u' => $uid, ':ym' => $ym . '-%']);
    $days = [];
    foreach ($st->fetchAll() as $r) {
        $days[$r['day']][] = ['date' => $r['date'], 'source' => $r['source'], 'reference' => $r['reference']];
    }
    json_out(['ym' => $ym, 'days' => (object) $days]);
}

function route_my_notes(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $kind = $_GET['kind'] ?? '';
    $offset = max(0, (int) ($_GET['offset'] ?? 0));
    $limit = 20;
    $st = db()->prepare('SELECT likes_seen_id, comments_seen_id FROM users WHERE id = ?');
    $st->execute([$uid]);
    [$likesSeen, $commentsSeen] = array_map('intval', $st->fetch(PDO::FETCH_NUM));
    // The newest heart on my notes right now: what opening the list marks seen (a heart
    // arriving while this runs stays new for next time).
    $st = db()->prepare('SELECT COALESCE(MAX(l.id), 0) FROM note_likes l JOIN notes n ON n.id = l.note_id WHERE n.user_id = ?');
    $st->execute([$uid]);
    $likesTop = (int) $st->fetchColumn();
    // New hearts / comments per note (shared notes only; others' comments only).
    $fresh = <<<'SQL'
        (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id AND l.id > :likes_seen
            AND n.is_public <> 0) AS new_likes,
        (SELECT COUNT(*) FROM note_comments c WHERE c.note_id = n.id AND c.id > :comments_seen AND c.user_id <> n.user_id
            AND n.is_public <> 0) AS new_comments
        SQL;
    $freshParams = [':likes_seen' => $likesSeen, ':comments_seen' => $commentsSeen];
    $shape = fn (array $rows) => with_share(array_map(fn ($n) => [
        'id' => (int) $n['id'],
        'is_public' => (bool) $n['is_public'],
        'like_count' => (int) $n['like_count'],
        'comment_count' => (int) $n['comment_count'],
        'new_likes' => (int) $n['new_likes'],
        'new_comments' => (int) $n['new_comments'],
    ] + $n, $rows), array_map('intval', array_column($rows, 'is_public', 'id')));
    $sql = <<<SQL
        SELECT n.id, n.date, n.kind, n.body, n.is_public, n.created_at, n.updated_at, q.title, q.reference,
            (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id) AS like_count,
            (SELECT COUNT(*) FROM note_comments c WHERE c.note_id = n.id) AS comment_count,
            {$fresh}
        FROM notes n LEFT JOIN qt_view q ON q.date = n.date
        WHERE n.user_id = :uid
        SQL;
    $params = [':uid' => $uid] + $freshParams;
    if (in_array($kind, NOTE_KINDS, true)) {
        $sql .= ' AND n.kind = :kind';
        $params[':kind'] = $kind;
    }
    $sql .= ' ORDER BY n.created_at DESC, n.id DESC LIMIT :limit OFFSET :offset'; // newest written first
    $params[':limit'] = $limit + 1;
    $params[':offset'] = $offset;
    $st = db()->prepare($sql);
    foreach ($params as $k => $v) {
        $st->bindValue($k, $v, is_int($v) ? PDO::PARAM_INT : PDO::PARAM_STR);
    }
    $st->execute();
    $rows = $st->fetchAll();
    // How many in all (this filter): the web list shows page numbers.
    $cnt = db()->prepare('SELECT COUNT(*) FROM notes WHERE user_id = ?' . (isset($params[':kind']) ? ' AND kind = ?' : ''));
    $cnt->execute(isset($params[':kind']) ? [$uid, $params[':kind']] : [$uid]);
    $out = ['notes' => $shape(array_slice($rows, 0, $limit)), 'has_more' => count($rows) > $limit,
        'total' => (int) $cnt->fetchColumn(), 'page_size' => $limit];
    if ($offset === 0) {
        // Every note (any kind, any page) with something new, latest reaction first: shown on top,
        // since the plain list is by date and filtered. Opening the list marks the hearts seen
        // (comments are marked seen in 받은 댓글).
        $st = db()->prepare(<<<SQL
            SELECT * FROM (
                SELECT n.id, n.date, n.kind, n.body, n.is_public, n.created_at, n.updated_at, q.title, q.reference,
                    (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id) AS like_count,
                    (SELECT COUNT(*) FROM note_comments c WHERE c.note_id = n.id) AS comment_count,
                    {$fresh},
                    MAX(
                        COALESCE((SELECT MAX(l.created_at) FROM note_likes l WHERE l.note_id = n.id AND l.id > :likes_seen), ''),
                        COALESCE((SELECT MAX(c.created_at) FROM note_comments c WHERE c.note_id = n.id AND c.id > :comments_seen AND c.user_id <> n.user_id), '')
                    ) AS last_at
                FROM notes n LEFT JOIN qt_view q ON q.date = n.date
                WHERE n.user_id = :uid AND n.is_public <> 0
            )
            WHERE new_likes > 0 OR new_comments > 0
            ORDER BY last_at DESC, id DESC
            LIMIT 20
            SQL);
        $st->execute([':uid' => $uid] + $freshParams);
        $out['reacted'] = $shape($st->fetchAll());
        db()->prepare('UPDATE users SET likes_seen_id = MAX(likes_seen_id, ?) WHERE id = ?')->execute([$likesTop, $uid]);
    }
    json_out($out);
}

function route_admin_stats(): void
{
    require_admin();
    $db = db();
    $since30 = date('Y-m-d', strtotime('-29 days'));
    $since7 = date('Y-m-d', strtotime('-6 days'));
    $one = fn (string $sql, array $p = []) => (function () use ($db, $sql, $p) {
        $st = $db->prepare($sql);
        $st->execute($p);
        return (int) $st->fetchColumn();
    })();

    // The overview covers members only: admin accounts (and their activity) are left out.
    $members = '(SELECT id FROM users WHERE is_admin = 0)';
    // Hearts given by members on notes that are still shared (what readers can see).
    $memberLikes = "(SELECT l.* FROM note_likes l JOIN notes n ON n.id = l.note_id
        WHERE n.is_public <> 0 AND l.user_id IN {$members})";
    // ... and on 성경 지식 posts.
    $kbLikes = "(SELECT * FROM kb_post_likes WHERE user_id IN {$members})";
    // Who did anything (note, check, highlight, heart) on which day, by the time they did it.
    $activity = <<<SQL
        SELECT user_id, substr(created_at, 1, 10) AS day, 'note' AS what FROM notes WHERE user_id IN {$members}
        UNION ALL SELECT user_id, substr(created_at, 1, 10), 'check' FROM checks WHERE user_id IN {$members}
        UNION ALL SELECT user_id, substr(done_at, 1, 10), 'check' FROM plan_checks WHERE user_id IN {$members}
        UNION ALL SELECT user_id, substr(created_at, 1, 10), 'highlight' FROM highlights WHERE user_id IN {$members}
        UNION ALL SELECT user_id, substr(created_at, 1, 10), 'like' FROM note_likes WHERE user_id IN {$members}
        UNION ALL SELECT user_id, substr(created_at, 1, 10), 'like' FROM kb_post_likes WHERE user_id IN {$members}
        SQL;

    $daily = [];
    for ($i = 29; $i >= 0; $i--) {
        $d = date('Y-m-d', strtotime("-{$i} days"));
        $daily[$d] = ['date' => $d, 'active_users' => 0, 'notes' => 0, 'signups' => 0];
    }
    $st = $db->prepare("SELECT day, COUNT(DISTINCT user_id) AS users, SUM(what = 'note') AS notes FROM ({$activity}) WHERE day >= ? GROUP BY day");
    $st->execute([$since30]);
    foreach ($st->fetchAll() as $r) {
        if (isset($daily[$r['day']])) {
            $daily[$r['day']]['active_users'] = (int) $r['users'];
            $daily[$r['day']]['notes'] = (int) $r['notes'];
        }
    }
    $st = $db->prepare('SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM users WHERE is_admin = 0 AND created_at >= ? GROUP BY day');
    $st->execute([$since30]);
    foreach ($st->fetchAll() as $r) {
        if (isset($daily[$r['day']])) {
            $daily[$r['day']]['signups'] = (int) $r['n'];
        }
    }

    [$from, $to, $period] = admin_period('30');
    json_out([
        'totals' => [
            'users' => $one('SELECT COUNT(*) FROM users WHERE is_admin = 0'),
            'admins' => $one('SELECT COUNT(*) FROM users WHERE is_admin = 1'),
            'active_7' => $one("SELECT COUNT(DISTINCT user_id) FROM ({$activity}) WHERE day >= ?", [$since7]),
            'active_30' => $one("SELECT COUNT(DISTINCT user_id) FROM ({$activity}) WHERE day >= ?", [$since30]),
            'notes' => $one("SELECT COUNT(*) FROM notes WHERE user_id IN {$members}"),
            'shared' => $one("SELECT COUNT(*) FROM notes WHERE is_public <> 0 AND user_id IN {$members}"),
            'checks' => $one("SELECT COUNT(*) FROM checks WHERE user_id IN {$members}"),
            'highlights' => $one("SELECT COUNT(*) FROM highlights WHERE user_id IN {$members}"),
            'likes' => $one("SELECT COUNT(*) FROM {$memberLikes}") + $one("SELECT COUNT(*) FROM {$kbLikes}"),
            'likes_kb' => $one("SELECT COUNT(*) FROM {$kbLikes}"),
            'likes_7' => $one("SELECT COUNT(*) FROM {$memberLikes} WHERE substr(created_at, 1, 10) >= ?", [$since7])
                + $one("SELECT COUNT(*) FROM {$kbLikes} WHERE substr(created_at, 1, 10) >= ?", [$since7]),
        ],
        'daily' => array_values($daily),
        'top_liked' => top_liked_notes($memberLikes, $members),
        'users' => admin_user_rows($from, $to),
        'period' => ['key' => $period, 'from' => $from, 'to' => $to],
    ]);
}

/**
 * The period for 사용자별 활동 and 접속 통계, in server (KST) dates like the rest of the admin stats:
 * ?period=today|7|30|90|365|all, or ?from=YYYY-MM-DD&to=YYYY-MM-DD. Returns [from, to, key];
 * from/to are null for "all".
 */
function admin_period(string $default): array
{
    $today = server_today();
    $from = $_GET['from'] ?? '';
    $to = $_GET['to'] ?? '';
    if (!is_string($from) || !is_string($to)) {
        fail('기간이 올바르지 않습니다.');
    }
    if ($from !== '' || $to !== '') {
        $from = date_param($from);
        $to = date_param($to);
        if ($from > $to) {
            [$from, $to] = [$to, $from];
        }
        return [$from, $to, 'custom'];
    }
    $key = is_string($_GET['period'] ?? null) ? $_GET['period'] : $default;
    return match ($key) {
        'today' => [$today, $today, 'today'],
        '7' => [date('Y-m-d', strtotime('-6 days')), $today, '7'],
        '90' => [date('Y-m-d', strtotime('-89 days')), $today, '90'],
        '365' => [date('Y-m-d', strtotime('-364 days')), $today, '365'],
        'all' => [null, null, 'all'],
        default => [date('Y-m-d', strtotime('-29 days')), $today, '30'],
    };
}

/** 사용자별 활동 for another period, without the rest of the overview. */
function route_admin_user_activity(): void
{
    require_admin();
    [$from, $to, $period] = admin_period('30');
    json_out(['users' => admin_user_rows($from, $to), 'period' => ['key' => $period, 'from' => $from, 'to' => $to]]);
}

/**
 * One row per member: what they did between $from and $to (KST dates, inclusive; null = ever),
 * counted by when they did it. Sign-up, last visit, last activity and whether notifications are on
 * now (on any device) are always shown as is.
 */
function admin_user_rows(?string $from, ?string $to): array
{
    // Hearts from members on notes still shared (what readers can see), as in the overview.
    $memberLikes = '(SELECT l.* FROM note_likes l JOIN notes n ON n.id = l.note_id
        WHERE n.is_public <> 0 AND l.user_id IN (SELECT id FROM users WHERE is_admin = 0))';
    $in = fn (string $col) => $from === null ? '1' : "substr({$col}, 1, 10) BETWEEN :from AND :to";
    $inD = $in('done_on');
    [$inV, $inC, $inP, $inN, $inH, $inL] = array_map($in, ['v.day', 'c.created_at', 'p.done_at', 'n.created_at', 'h.created_at', 'l.created_at']);
    $sql = <<<SQL
        SELECT u.id, u.name, u.email, u.is_admin, u.created_at, u.last_login_at, u.last_seen_at,
            EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id = u.id) AS push_on,
            (SELECT COUNT(DISTINCT v.day) FROM visits v WHERE v.user_id = u.id AND {$inV}) AS visit_days,
            (SELECT COUNT(*) FROM (SELECT done_on FROM checks WHERE user_id = u.id AND done_on <> '' AND {$inD}
                UNION SELECT done_on FROM plan_checks WHERE user_id = u.id AND done_on <> '' AND {$inD})) AS done_days,
            (SELECT COUNT(*) FROM checks c WHERE c.user_id = u.id AND {$inC}) AS checked,
            (SELECT COUNT(*) FROM plan_checks p WHERE p.user_id = u.id AND {$inP}) AS plan_done,
            (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id AND n.kind = 'meditation' AND {$inN}) AS meditation,
            (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id AND n.kind = 'thanks' AND {$inN}) AS thanks,
            (SELECT COUNT(*) FROM notes n WHERE n.user_id = u.id AND n.is_public <> 0 AND {$inN}) AS shared,
            (SELECT COUNT(*) FROM highlights h WHERE h.user_id = u.id AND {$inH}) AS highlights,
            (SELECT COUNT(*) FROM note_comments c WHERE c.user_id = u.id AND {$inC}) AS comments,
            (SELECT COUNT(*) FROM {$memberLikes} l JOIN notes n ON n.id = l.note_id WHERE n.user_id = u.id AND {$inL}) AS likes_received,
            (SELECT COUNT(*) FROM {$memberLikes} l WHERE l.user_id = u.id AND {$inL})
                + (SELECT COUNT(*) FROM kb_post_likes l WHERE l.user_id = u.id AND {$inL}) AS likes_given,
            NULLIF(MAX(
                COALESCE((SELECT MAX(created_at) FROM notes WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(created_at) FROM checks WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(done_at) FROM plan_checks WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(created_at) FROM highlights WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(created_at) FROM note_comments WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(created_at) FROM note_likes WHERE user_id = u.id), ''),
                COALESCE((SELECT MAX(created_at) FROM kb_post_likes WHERE user_id = u.id), '')
            ), '') AS last_active_at
        FROM users u
        WHERE u.is_admin = 0
        ORDER BY u.created_at DESC
        SQL;
    $st = db()->prepare($sql);
    $st->execute($from === null ? [] : [':from' => $from, ':to' => $to]);
    $intCols = ['id', 'visit_days', 'done_days', 'checked', 'plan_done', 'meditation', 'thanks', 'shared', 'highlights', 'comments',
        'likes_received', 'likes_given'];
    return array_map(function ($r) use ($intCols) {
        foreach ($intCols as $c) {
            $r[$c] = (int) $r[$c];
        }
        $r['is_admin'] = (bool) $r['is_admin'];
        $r['push_on'] = (bool) $r['push_on'];
        return $r;
    }, $st->fetchAll());
}

/** Members' notes with the most hearts from members. Shows their words, so only those shared with everyone. */
function top_liked_notes(string $memberLikes, string $members, int $limit = 5): array
{
    $st = db()->prepare(<<<SQL
        SELECT n.id, n.date, n.kind, n.body, n.created_at, u.name AS author, COUNT(*) AS likes
        FROM {$memberLikes} l
        JOIN notes n ON n.id = l.note_id
        JOIN users u ON u.id = n.user_id
        WHERE n.user_id IN {$members} AND n.is_public = 1
        GROUP BY n.id
        ORDER BY likes DESC, n.created_at DESC
        LIMIT {$limit}
        SQL);
    $st->execute();
    return array_map(fn ($r) => [
        'id' => (int) $r['id'],
        'likes' => (int) $r['likes'],
        'body' => mb_substr($r['body'], 0, 120),
    ] + $r, $st->fetchAll());
}

function route_admin_user(): void
{
    require_admin();
    $id = (int) ($_GET['id'] ?? 0);
    $st = db()->prepare('SELECT id, name, email, is_admin, created_at, last_login_at, last_seen_at FROM users WHERE id = ?');
    $st->execute([$id]);
    $user = $st->fetch() ?: fail('사용자를 찾을 수 없습니다.', 404);
    $visitMonths = array_fill_keys(recent_months(12), 0);
    $st = db()->prepare('SELECT substr(day, 1, 7) AS ym, COUNT(DISTINCT day) AS n FROM visits WHERE user_id = ? GROUP BY ym');
    $st->execute([$id]);
    foreach ($st->fetchAll() as $r) {
        if (isset($visitMonths[$r['ym']])) {
            $visitMonths[$r['ym']] = (int) $r['n'];
        }
    }
    json_out([
        'user' => public_user($user) + [
            'created_at' => $user['created_at'],
            'last_login_at' => $user['last_login_at'],
            'last_seen_at' => $user['last_seen_at'],
        ],
        'visit_months' => array_map(fn ($ym, $n) => ['ym' => $ym, 'days' => $n], array_keys($visitMonths), $visitMonths),
        'recent_done' => recent_done($id),
    ] + user_stats($id));
}

/** The last $limit passages a member marked done (오늘 QT 완료 or 권별 QT), newest first: when and which passage. */
function recent_done(int $uid, int $limit = 3): array
{
    $done = DONE_SQL;
    $st = db()->prepare(<<<SQL
        SELECT d.date, d.done_at, d.source, COALESCE(NULLIF(q.reference, ''), q.title, '') AS reference
        FROM ({$done}) d
        LEFT JOIN qt_view q ON q.date = d.date
        ORDER BY d.done_at DESC
        LIMIT {$limit}
        SQL);
    $st->execute([':u' => $uid]);
    return $st->fetchAll();
}

// ---------- awards ----------

const STREAK_BADGES = [3, 7, 30, 90, 365];

function day_number(string $date): int
{
    return intdiv((int) strtotime($date . ' 00:00:00 UTC'), 86400);
}

function day_from_number(int $n): string
{
    return gmdate('Y-m-d', $n * 86400);
}

/**
 * Badges are derived from the days a QT was actually done (done_days), like the streaks in 통계.
 * Streak badges repeat: an unbroken run of L days earns floor(L / N) of the N-day badge.
 * Month/year badges need a QT done on every day of that calendar month/year.
 */
function compute_awards(int $uid): array
{
    $dates = done_days($uid);

    // Consecutive runs as [startDayNumber, length].
    $runs = [];
    $prev = null;
    foreach ($dates as $d) {
        $n = day_number($d);
        if ($prev !== null && $n === $prev + 1) {
            $runs[count($runs) - 1][1]++;
        } else {
            $runs[] = [$n, 1];
        }
        $prev = $n;
    }

    $current = streak($uid);
    $streakBadges = [];
    foreach (STREAK_BADGES as $days) {
        $count = 0;
        $first = null;
        $last = null;
        foreach ($runs as [$start, $len]) {
            $times = intdiv($len, $days);
            if ($times === 0) {
                continue;
            }
            $count += $times;
            $first ??= $start + $days - 1;
            $last = $start + $times * $days - 1;
        }
        $streakBadges[] = [
            'days' => $days,
            'count' => $count,
            'first_at' => $first === null ? null : day_from_number($first),
            'last_at' => $last === null ? null : day_from_number($last),
            // Progress of the current streak toward its next N-day mark.
            'progress' => $current % $days,
        ];
    }

    $perMonth = [];
    $perYear = [];
    foreach ($dates as $d) {
        $perMonth[substr($d, 0, 7)] = ($perMonth[substr($d, 0, 7)] ?? 0) + 1;
        $perYear[substr($d, 0, 4)] = ($perYear[substr($d, 0, 4)] ?? 0) + 1;
    }
    $months = [];
    foreach ($perMonth as $ym => $n) {
        if ($n === (int) date('t', strtotime($ym . '-01'))) {
            $months[] = $ym;
        }
    }
    $years = [];
    foreach ($perYear as $y => $n) {
        if ($n === (int) date('z', strtotime($y . '-12-31')) + 1) {
            $years[] = (string) $y;
        }
    }
    rsort($months);
    rsort($years);

    $ym = substr(today(), 0, 7);
    $y = substr(today(), 0, 4);
    return [
        'streak' => ['current' => $current, 'longest' => longest_streak($uid)],
        'streak_badges' => $streakBadges,
        'months' => $months,
        'years' => $years,
        'month_progress' => ['ym' => $ym, 'checked' => $perMonth[$ym] ?? 0, 'days' => (int) date('t')],
        'year_progress' => ['year' => $y, 'checked' => $perYear[$y] ?? 0, 'days' => (int) date('z', strtotime($y . '-12-31')) + 1],
    ];
}

/** Flat badge => count map, used to detect what a single action just earned. */
function award_counts(int $uid): array
{
    $a = compute_awards($uid);
    $out = [];
    foreach ($a['streak_badges'] as $b) {
        $out["streak:{$b['days']}"] = $b['count'];
    }
    foreach ($a['months'] as $m) {
        $out["month:{$m}"] = 1;
    }
    foreach ($a['years'] as $y) {
        $out["year:{$y}"] = 1;
    }
    return $out;
}

/**
 * The badges a completion just earned: [{type, value, count}], count = times earned so far. They all
 * come with the first QT of a day, so they are given once a day, even if it is undone and redone.
 */
function earned_awards(int $uid, array $before): array
{
    $earned = [];
    foreach (award_counts($uid) as $key => $n) {
        if ($n > ($before[$key] ?? 0)) {
            [$type, $value] = explode(':', $key, 2);
            $earned[] = ['type' => $type, 'value' => $value, 'count' => $n];
        }
    }
    if ($earned === []) {
        return [];
    }
    $st = db()->prepare('UPDATE users SET award_day = :d WHERE id = :u AND award_day <> :d');
    $st->execute([':d' => today(), ':u' => $uid]);
    return $st->rowCount() > 0 ? $earned : [];
}

/**
 * 나눔·QT 완료 badges: the steps, how many the member has now, and the steps reached. A badge once
 * given ($cheered) stays, even if notes or completions are taken back.
 */
function step_badges(array $steps, int $count, int $cheered): array
{
    $top = max($count, $cheered);
    return ['steps' => $steps, 'count' => $count, 'earned' => array_values(array_filter($steps, fn ($s) => $s <= $top))];
}

/** Completed QT days with their passage reference; the client maps them to books and chapters. */
function route_my_books(): void
{
    $u = require_user();
    // A day counts toward 성경 읽기 if completed EITHER as 오늘 QT (checks) or 권별 QT (plan_checks).
    $st = db()->prepare(<<<'SQL'
        SELECT q.date, q.reference
        FROM qt_view q
        WHERE q.reference <> ''
          AND ((q.date <= ? AND EXISTS (SELECT 1 FROM checks c WHERE c.user_id = ? AND c.date = q.date))
            OR EXISTS (SELECT 1 FROM plan_checks p WHERE p.user_id = ? AND p.date = q.date))
        ORDER BY q.date
        SQL);
    $uid = (int) $u['id'];
    $st->execute([today(), $uid, $uid]);
    json_out(['days' => $st->fetchAll(PDO::FETCH_ASSOC)]);
}

/**
 * 권별 QT: every entered day's reference + title (released or not — members only) (the client groups them by book),
 * and which the member has completed on their own schedule.
 */
function route_plan(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $st = db()->query('SELECT date, source_date, reference, title FROM qt_view WHERE reference <> \'\' ORDER BY date');
    $days = $st->fetchAll(PDO::FETCH_ASSOC);
    $st = db()->prepare('SELECT date, done_at FROM plan_checks WHERE user_id = ?');
    $st->execute([$uid]);
    $done = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
        $done[$r['date']] = $r['done_at'];
    }
    // Passages opened more than once are one entry in the client: which of their dates were done as 오늘 QT
    // tells how many times the member has read them.
    $st = db()->prepare('SELECT c.date FROM checks c JOIN qt_days q ON q.date = c.date
        WHERE c.user_id = ? AND (q.source_date IS NOT NULL OR q.date IN (SELECT source_date FROM qt_days WHERE source_date IS NOT NULL))');
    $st->execute([$uid]);
    $out = ['days' => $days, 'done' => $done, 'checked' => $st->fetchAll(PDO::FETCH_COLUMN)];
    if ($u['is_admin']) {
        // Every occupied date (any reference), so the editor can suggest a free open date.
        $out['taken'] = db()->query('SELECT date, title FROM qt_view ORDER BY date')->fetchAll(PDO::FETCH_KEY_PAIR);
    }
    json_out($out);
}

function route_plan_check(): void
{
    $u = require_user();
    $date = date_param(input()['date'] ?? null);
    if (find_qt($date) === null) {
        fail('완료할 수 있는 QT가 아닙니다.');
    }
    $uid = (int) $u['id'];
    $counted = counts_for_books($uid, $date);
    $cheer = 0;
    $earned = [];
    if (!empty(input()['done'])) {
        $before = award_counts($uid);
        $cheer = add_plan_check($uid, $date) ? qt_cheer($uid) : 0;
        $earned = earned_awards($uid, $before);
    } else {
        db()->prepare('DELETE FROM plan_checks WHERE user_id = ? AND date = ?')->execute([$uid, $date]);
    }
    $st = db()->prepare('SELECT done_at FROM plan_checks WHERE user_id = ? AND date = ?');
    $st->execute([$uid, $date]);
    $doneAt = $st->fetchColumn();
    json_out(['date' => $date, 'done' => $doneAt !== false, 'done_at' => $doneAt ?: null, 'new_awards' => $earned,
        'book_day' => !$counted && $doneAt !== false, 'qt_cheer' => $cheer]);
}

function route_my_awards(): void
{
    $u = require_user();
    $uid = (int) $u['id'];
    $st = db()->prepare('SELECT share_cheered, qt_cheered FROM users WHERE id = ?');
    $st->execute([$uid]);
    $given = $st->fetch();
    json_out(compute_awards($uid) + [
        'share_badges' => step_badges(SHARE_CHEERS, share_count($uid), (int) $given['share_cheered']),
        'qt_badges' => step_badges(QT_CHEERS, qt_count($uid), (int) $given['qt_cheered']),
    ]);
}

// ---------- visit & YouTube tracking ----------

const VISIT_SESSION_MINUTES = 30;
const DEVICES = ['mobile', 'tablet', 'desktop'];
const OSES = ['ios', 'android', 'windows', 'mac', 'other'];

/** The operating system of this request, name only. iPads say they are Macs; the page tells them apart by touch. */
function request_os(string $device): string
{
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    return match (true) {
        preg_match('/iPhone|iPad|iPod/i', $ua) === 1 => 'ios',
        stripos($ua, 'Android') !== false => 'android',
        stripos($ua, 'Windows') !== false => 'windows',
        stripos($ua, 'Macintosh') !== false => $device === 'desktop' ? 'mac' : 'ios',
        default => 'other',
    };
}

function is_bot_request(): bool
{
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    return $ua === '' || preg_match('/bot|crawl|spider|slurp|headless|preview|lighthouse|curl|wget|python|monitor/i', $ua) === 1;
}

const GEOIP_V4 = __DIR__ . '/geoip/ipv4.bin';
const GEOIP_RECORD = 6; // 4-byte big-endian range start + 2-byte country code

/**
 * Country of an IPv4 address from the bundled DB-IP Lite table (CC BY 4.0), by
 * binary search over sorted range starts. 'ZZ' when unknown, private or IPv6.
 */
function ip_country(string $ip): string
{
    if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
        return 'ZZ';
    }
    $size = @filesize(GEOIP_V4);
    $fh = $size ? @fopen(GEOIP_V4, 'rb') : false;
    if ($fh === false) {
        return 'ZZ';
    }
    $target = ip2long($ip);
    $lo = 0;
    $hi = intdiv($size, GEOIP_RECORD) - 1;
    $found = null;
    while ($lo <= $hi) {
        $mid = ($lo + $hi) >> 1;
        fseek($fh, $mid * GEOIP_RECORD);
        $rec = fread($fh, GEOIP_RECORD);
        if ($rec === false || strlen($rec) !== GEOIP_RECORD) {
            break;
        }
        if (unpack('N', $rec)[1] <= $target) {
            $found = substr($rec, 4, 2);
            $lo = $mid + 1;
        } else {
            $hi = $mid - 1;
        }
    }
    fclose($fh);
    return ($found !== null && preg_match('/^[A-Z]{2}$/', $found)) ? $found : 'ZZ';
}

/** Anonymous per-browser id generated client-side (random UUID). No IP is stored, only its country. */
function visitor_in(): string
{
    $v = input()['visitor'] ?? '';
    if (!is_string($v) || !preg_match('/^[A-Za-z0-9-]{16,64}$/', $v)) {
        fail('잘못된 요청입니다.');
    }
    return $v;
}

function route_visit(): void
{
    if (is_bot_request()) {
        json_out(['ok' => true, 'recorded' => false]);
    }
    report_nudge(); // weekends: send any weekly reports the scheduled call missed
    $visitor = visitor_in();
    $device = input()['device'] ?? 'desktop';
    if (!in_array($device, DEVICES, true)) {
        $device = 'desktop';
    }
    $u = current_user();
    $db = db();
    if ($u !== null) {
        $db->prepare('UPDATE users SET last_seen_at = ? WHERE id = ?')->execute([now(), $u['id']]);
    }
    // One visit per browser per 30 minutes; a login within that window attaches the user.
    $st = $db->prepare('SELECT id, user_id FROM visits WHERE visitor = ? AND at >= ? ORDER BY at DESC LIMIT 1');
    $st->execute([$visitor, date('Y-m-d H:i:s', time() - VISIT_SESSION_MINUTES * 60)]);
    $recent = $st->fetch();
    if ($recent) {
        if ($u !== null && $recent['user_id'] === null) {
            $db->prepare('UPDATE visits SET user_id = ? WHERE id = ?')->execute([$u['id'], $recent['id']]);
        }
        json_out(['ok' => true, 'recorded' => false]);
    }
    // Each new row costs a GeoIP lookup and disk, and the visitor id is client-chosen,
    // so cap new rows per source to keep a flood of random ids from filling the table.
    $ipKey = ip_hash();
    $since = time() - 3600;
    $db->prepare('DELETE FROM rate_hits WHERE bucket = ? AND at < ?')->execute(['visit', $since]);
    $st = $db->prepare('SELECT COUNT(*) FROM rate_hits WHERE bucket = ? AND key = ? AND at > ?');
    $st->execute(['visit', $ipKey, $since]);
    if ((int) $st->fetchColumn() >= 120) {
        json_out(['ok' => true, 'recorded' => false]);
    }
    $db->prepare('INSERT INTO rate_hits (bucket, key, at) VALUES (?, ?, ?)')->execute(['visit', $ipKey, time()]);
    $db->prepare('INSERT INTO visits (day, at, visitor, user_id, device, os, country) VALUES (?, ?, ?, ?, ?, ?, ?)')
        ->execute([server_today(), now(), $visitor, $u['id'] ?? null, $device, request_os($device), ip_country((string) ($_SERVER['REMOTE_ADDR'] ?? ''))]);
    json_out(['ok' => true, 'recorded' => true]);
}

function route_track_youtube(): void
{
    if (is_bot_request()) {
        json_out(['ok' => true, 'recorded' => false]);
    }
    $visitor = visitor_in();
    $qtDate = date_param(input()['date'] ?? null);
    $action = input()['action'] ?? '';
    if (!in_array($action, ['play', 'open'], true)) {
        fail('잘못된 요청입니다.');
    }
    $db = db();
    // Ignore repeat clicks on the same video by the same browser within 10 minutes.
    $st = $db->prepare('SELECT 1 FROM youtube_clicks WHERE visitor = ? AND qt_date = ? AND action = ? AND at >= ?');
    $st->execute([$visitor, $qtDate, $action, date('Y-m-d H:i:s', time() - 600)]);
    if ($st->fetchColumn()) {
        json_out(['ok' => true, 'recorded' => false]);
    }
    $u = current_user();
    $db->prepare('INSERT INTO youtube_clicks (qt_date, day, at, visitor, user_id, action) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([$qtDate, server_today(), now(), $visitor, $u['id'] ?? null, $action]);
    json_out(['ok' => true, 'recorded' => true]);
}

/** Last 30 days as an ordered map day => $template. */
function last_30_days(array $template): array
{
    $out = [];
    for ($i = 29; $i >= 0; $i--) {
        $d = date('Y-m-d', strtotime("-{$i} days"));
        $out[$d] = ['date' => $d] + $template;
    }
    return $out;
}

/**
 * Admin traffic is left out of the analytics. Any browser that has ever been used
 * while signed in as an admin is excluded, including its visits before that login.
 */
const ADMIN_VISITORS = '(SELECT visitor FROM visits WHERE user_id IN (SELECT id FROM users WHERE is_admin = 1))';
const VISITS_EXCLUDING_ADMINS = '(SELECT * FROM visits WHERE visitor NOT IN ' . ADMIN_VISITORS . ')';
const CLICKS_EXCLUDING_ADMINS = '(SELECT * FROM youtube_clicks WHERE visitor NOT IN ' . ADMIN_VISITORS
    . ' AND (user_id IS NULL OR user_id NOT IN (SELECT id FROM users WHERE is_admin = 1)))';

/** Longer periods are charted by week, then by month, so the bars stay readable. */
const CHART_DAYS_MAX = 62;
const CHART_WEEKS_MAX = 371;

/** The bars of a chart from $from to $to, each ['date' => first day, 'to' => last day], by first day of the day, week (from Sunday) or month. */
function chart_buckets(string $from, string $to, string $unit): array
{
    $out = [];
    for ($d = $from; $d <= $to; $d = date('Y-m-d', strtotime("{$end} +1 day"))) {
        $end = match ($unit) {
            'month' => date('Y-m-t', strtotime($d)),
            'week' => date('Y-m-d', strtotime($d . ' +' . (6 - (int) date('w', strtotime($d))) . ' days')),
            default => $d,
        };
        $out[] = ['date' => $d, 'to' => min($end, $to)];
    }
    return $out;
}

/** 접속 통계 for a period (default: the last 365 days). Visits are never deleted, so any past period can be asked for. */
function route_admin_visits(): void
{
    require_admin();
    $db = db();
    $today = server_today();
    $since7 = date('Y-m-d', strtotime('-6 days'));
    $first = (string) ($db->query('SELECT MIN(day) FROM visits')->fetchColumn() ?: $today);
    [$from, $to, $key] = admin_period('365');
    $to = min($to ?? $today, $today);
    $from = min($from ?? $first, $to);
    $start = min(max($from, $first), $to); // no empty bars before visits were first recorded

    $visits = VISITS_EXCLUDING_ADMINS;
    $all = function (string $sql, array $p) use ($db): array {
        $st = $db->prepare($sql);
        $st->execute($p);
        return $st->fetchAll();
    };
    $one = fn (string $sql, array $p): int => (int) current($all($sql, $p)[0]);
    $in = [$from, $to];

    $span = (int) round((strtotime($to) - strtotime($start)) / 86400) + 1;
    $unit = $span <= CHART_DAYS_MAX ? 'day' : ($span <= CHART_WEEKS_MAX ? 'week' : 'month');
    $bucket = [
        'day' => 'day',
        'week' => "date(day, '-' || strftime('%w', day) || ' days')",
        'month' => "substr(day, 1, 7) || '-01'",
    ][$unit];
    // Someone who came on several days of a week (month) is one visitor of it. The first bar may begin mid-week: MAX.
    $counts = array_column($all(
        "SELECT MAX({$bucket}, ?) AS b, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS visits, COUNT(DISTINCT user_id) AS members
        FROM {$visits} WHERE day BETWEEN ? AND ? GROUP BY b",
        [$start, $start, $to],
    ), null, 'b');
    $series = array_map(fn ($b) => $b + [
        'visitors' => (int) ($counts[$b['date']]['visitors'] ?? 0),
        'visits' => (int) ($counts[$b['date']]['visits'] ?? 0),
        'members' => (int) ($counts[$b['date']]['members'] ?? 0),
    ], chart_buckets($start, $to, $unit));

    $hours = array_fill(0, 24, 0);
    foreach ($all("SELECT CAST(substr(at, 12, 2) AS INTEGER) AS hr, COUNT(*) AS n FROM {$visits} WHERE day BETWEEN ? AND ? GROUP BY hr", $in) as $r) {
        $hours[(int) $r['hr']] = (int) $r['n'];
    }

    $devices = array_fill_keys(DEVICES, 0);
    foreach ($all("SELECT device, COUNT(*) AS n FROM {$visits} WHERE day BETWEEN ? AND ? GROUP BY device", $in) as $r) {
        if (isset($devices[$r['device']])) {
            $devices[$r['device']] = (int) $r['n'];
        }
    }

    $oses = array_fill_keys(OSES, 0);
    $osUnknown = 0; // visits from before the OS was kept
    foreach ($all("SELECT os, COUNT(*) AS n FROM {$visits} WHERE day BETWEEN ? AND ? GROUP BY os", $in) as $r) {
        if ($r['os'] === null) {
            $osUnknown = (int) $r['n'];
        } else {
            $oses[isset($oses[$r['os']]) ? $r['os'] : 'other'] += (int) $r['n'];
        }
    }

    // Visitors who were not signed in, by country. Only visits recorded since country
    // tracking began count; a visit that later gained a login is a member visit.
    $anon = "(SELECT * FROM {$visits} WHERE user_id IS NULL AND country IS NOT NULL)";
    $countries = array_map(
        fn ($r) => ['country' => $r['country'], 'visitors' => (int) $r['visitors'], 'visits' => (int) $r['visits']],
        $all("SELECT country, COUNT(DISTINCT visitor) AS visitors, COUNT(*) AS visits
            FROM {$anon} AS a WHERE day BETWEEN ? AND ?
            GROUP BY country ORDER BY country = 'ZZ', visitors DESC, visits DESC, country", $in),
    );

    json_out([
        'period' => ['key' => $key, 'from' => $from, 'to' => $to, 'start' => $start, 'first' => $first],
        'anonymous' => [
            'visitors' => $one("SELECT COUNT(DISTINCT visitor) FROM {$anon} AS a WHERE day BETWEEN ? AND ?", $in),
            'visits' => $one("SELECT COUNT(*) FROM {$anon} AS a WHERE day BETWEEN ? AND ?", $in),
            'since' => $db->query('SELECT MIN(day) FROM visits WHERE country IS NOT NULL')->fetchColumn() ?: null,
            'countries' => $countries,
        ],
        'totals' => [
            'today_visitors' => $one("SELECT COUNT(DISTINCT visitor) FROM {$visits} WHERE day = ?", [$today]),
            'today_visits' => $one("SELECT COUNT(*) FROM {$visits} WHERE day = ?", [$today]),
            'visitors_7' => $one("SELECT COUNT(DISTINCT visitor) FROM {$visits} WHERE day >= ?", [$since7]),
            'visitors' => $one("SELECT COUNT(DISTINCT visitor) FROM {$visits} WHERE day BETWEEN ? AND ?", $in),
            'visits' => $one("SELECT COUNT(*) FROM {$visits} WHERE day BETWEEN ? AND ?", $in),
            'members' => $one("SELECT COUNT(DISTINCT user_id) FROM {$visits} WHERE day BETWEEN ? AND ? AND user_id IS NOT NULL", $in),
        ],
        'unit' => $unit,
        'series' => $series,
        'hours' => $hours,
        'devices' => $devices,
        'oses' => $oses,
        'os_unknown' => $osUnknown,
        'os_since' => $db->query('SELECT MIN(day) FROM visits WHERE os IS NOT NULL')->fetchColumn() ?: null,
    ]);
}

function route_admin_youtube(): void
{
    require_admin();
    $db = db();
    $since30 = date('Y-m-d', strtotime('-29 days'));
    $one = function (string $sql, array $p = []) use ($db): int {
        $st = $db->prepare($sql);
        $st->execute($p);
        return (int) $st->fetchColumn();
    };

    $daily = last_30_days(['clicks' => 0]);
    $st = $db->prepare('SELECT day, COUNT(*) AS n FROM ' . CLICKS_EXCLUDING_ADMINS . ' WHERE day >= ? GROUP BY day');
    $st->execute([$since30]);
    foreach ($st->fetchAll() as $r) {
        if (isset($daily[$r['day']])) {
            $daily[$r['day']]['clicks'] = (int) $r['n'];
        }
    }

    $clicks = CLICKS_EXCLUDING_ADMINS;
    $st = $db->query(<<<SQL
        SELECT c.qt_date, q.title, q.reference, q.youtube_url,
            SUM(c.action = 'play') AS plays,
            SUM(c.action = 'open') AS opens,
            COUNT(DISTINCT c.visitor) AS visitors,
            MAX(c.at) AS last_at
        FROM {$clicks} AS c LEFT JOIN qt_view q ON q.date = c.qt_date
        GROUP BY c.qt_date
        ORDER BY (plays + opens) DESC, c.qt_date DESC
        LIMIT 100
        SQL);
    $byVideo = array_map(fn ($r) => [
        'qt_date' => $r['qt_date'],
        'title' => $r['title'],
        'reference' => $r['reference'],
        'youtube_url' => $r['youtube_url'],
        'plays' => (int) $r['plays'],
        'opens' => (int) $r['opens'],
        'visitors' => (int) $r['visitors'],
        'last_at' => $r['last_at'],
    ], $st->fetchAll());

    json_out([
        'totals' => [
            'clicks' => $one('SELECT COUNT(*) FROM ' . CLICKS_EXCLUDING_ADMINS),
            'plays' => $one('SELECT COUNT(*) FROM ' . CLICKS_EXCLUDING_ADMINS . " WHERE action = 'play'"),
            'opens' => $one('SELECT COUNT(*) FROM ' . CLICKS_EXCLUDING_ADMINS . " WHERE action = 'open'"),
            'clicks_30' => $one('SELECT COUNT(*) FROM ' . CLICKS_EXCLUDING_ADMINS . ' WHERE day >= ?', [$since30]),
            'visitors_30' => $one('SELECT COUNT(DISTINCT visitor) FROM ' . CLICKS_EXCLUDING_ADMINS . ' WHERE day >= ?', [$since30]),
            'videos' => $one("SELECT COUNT(*) FROM qt_days WHERE youtube_url <> ''"),
        ],
        'daily' => array_values($daily),
        'videos' => $byVideo,
        'music_url' => music_url(),
        'prayer_music_url' => prayer_music_url(),
    ]);
}
