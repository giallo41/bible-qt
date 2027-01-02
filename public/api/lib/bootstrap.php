<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

date_default_timezone_set('Asia/Seoul');
ini_set('display_errors', '0');

/**
 * Deployment-relative suffix so a copy served under a sub-path (e.g. /_stage/)
 * gets its own database file and session cookie.
 */
function instance_suffix(): string
{
    $base = trim(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php', 2), '/');
    return $base === '' ? '' : '-' . preg_replace('/[^A-Za-z0-9_]/', '', $base);
}

/** ~/data, next to (not inside) the web root. */
function data_dir(): string
{
    $dir = getenv('BIBLEQT_DATA_DIR') ?: '';
    if ($dir === '') {
        $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '') ?: dirname(__DIR__, 3);
        $dir = dirname($root) . '/data';
    }
    if (!is_dir($dir)) {
        mkdir($dir, 0700, true);
    }
    return $dir;
}

function now(): string
{
    return date('Y-m-d H:i:s');
}

/**
 * The visitor's own time zone, from the X-Timezone header the app sends with every request
 * (the browser's IANA zone, e.g. "America/New_York"). Missing or unusable → the server's
 * zone (Asia/Seoul). Offsets are capped at what real zones use (UTC-12 … UTC+14).
 */
function viewer_timezone(): DateTimeZone
{
    static $tz = null;
    if ($tz !== null) {
        return $tz;
    }
    $name = (string) ($_SERVER['HTTP_X_TIMEZONE'] ?? '');
    if ($name !== '' && strlen($name) <= 64 && preg_match('~^[A-Za-z][A-Za-z0-9_+\-]*(/[A-Za-z0-9_+\-]+){0,2}$~', $name)) {
        try {
            $candidate = new DateTimeZone($name);
            $offset = $candidate->getOffset(new DateTimeImmutable('now'));
            if ($offset >= -12 * 3600 && $offset <= 14 * 3600) {
                return $tz = $candidate;
            }
        } catch (Exception) {
            // not a zone PHP knows: fall through to the server's
        }
    }
    return $tz = new DateTimeZone(date_default_timezone_get());
}

/** The visitor's zone name when the app sent a usable one, else ''. */
function viewer_timezone_name(): string
{
    $sent = (string) ($_SERVER['HTTP_X_TIMEZONE'] ?? '');
    return $sent !== '' && viewer_timezone()->getName() === $sent ? $sent : '';
}

/** The visitor's local date: QT days open at 00:00 where the visitor is. */
function today(): string
{
    return (new DateTimeImmutable('now', viewer_timezone()))->format('Y-m-d');
}

/** The server's date (KST), for site-wide statistics that need one calendar for everyone. */
function server_today(): string
{
    return date('Y-m-d');
}

/** The newest date already open somewhere on Earth (UTC+14): a QT dated after it has no readers yet. */
function release_frontier(): string
{
    return gmdate('Y-m-d', time() + 14 * 3600);
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . data_dir() . '/bibleqt' . instance_suffix() . '.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('PRAGMA busy_timeout = 5000');
    migrate($pdo);
    return $pdo;
}

const SCHEMA_VERSION = 40;

function migrate(PDO $pdo): void
{
    if ((int) $pdo->query('PRAGMA user_version')->fetchColumn() >= SCHEMA_VERSION) {
        return;
    }
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        // Re-read inside the lock in case another request migrated first.
        $version = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
        if ($version < 1) {
            migrate_v1($pdo);
        }
        if ($version < 2) {
            migrate_v2($pdo);
        }
        if ($version < 3) {
            migrate_v3($pdo);
        }
        if ($version < 4) {
            migrate_v4($pdo);
        }
        if ($version < 5) {
            migrate_v5($pdo);
        }
        if ($version < 6) {
            migrate_v6($pdo);
        }
        if ($version < 7) {
            migrate_v7($pdo);
        }
        if ($version < 8) {
            migrate_v8($pdo);
        }
        if ($version < 9) {
            migrate_v9($pdo);
        }
        if ($version < 10) {
            migrate_v10($pdo);
        }
        if ($version < 11) {
            migrate_v11($pdo);
        }
        if ($version < 12) {
            migrate_v12($pdo);
        }
        if ($version < 13) {
            migrate_v13($pdo);
        }
        if ($version < 14) {
            migrate_v14($pdo);
        }
        if ($version < 15) {
            migrate_v15($pdo);
        }
        if ($version < 16) {
            migrate_v16($pdo);
        }
        if ($version < 17) {
            migrate_v17($pdo);
        }
        if ($version < 18) {
            migrate_v18($pdo);
        }
        if ($version < 19) {
            migrate_v19($pdo);
        }
        if ($version < 20) {
            migrate_v20($pdo);
        }
        if ($version < 21) {
            migrate_v21($pdo);
        }
        if ($version < 22) {
            migrate_v22($pdo);
        }
        if ($version < 23) {
            migrate_v23($pdo);
        }
        if ($version < 24) {
            migrate_v24($pdo);
        }
        if ($version < 25) {
            migrate_v25($pdo);
        }
        if ($version < 26) {
            migrate_v26($pdo);
        }
        if ($version < 27) {
            migrate_v27($pdo);
        }
        if ($version < 28) {
            migrate_v28($pdo);
        }
        if ($version < 29) {
            migrate_v29($pdo);
        }
        if ($version < 30) {
            migrate_v30($pdo);
        }
        if ($version < 31) {
            migrate_v31($pdo);
        }
        if ($version < 32) {
            migrate_v32($pdo);
        }
        if ($version < 33) {
            migrate_v33($pdo);
        }
        if ($version < 34) {
            migrate_v34($pdo);
        }
        if ($version < 35) {
            migrate_v35($pdo);
        }
        if ($version < 36) {
            migrate_v36($pdo);
        }
        if ($version < 37) {
            migrate_v37($pdo);
        }
        if ($version < 38) {
            migrate_v38($pdo);
        }
        if ($version < 39) {
            migrate_v39($pdo);
        }
        if ($version < 40) {
            migrate_v40($pdo);
        }
        $pdo->exec('PRAGMA user_version = ' . SCHEMA_VERSION);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
}

/**
 * 성경 지식 becomes a blog per book: any number of dated posts, newest first.
 * Each v9 article moves over as one post (its one-line summary becomes the title).
 */
function migrate_v10(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE bible_knowledge_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book INTEGER NOT NULL CHECK (book BETWEEN 1 AND 66),
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
        );
        CREATE INDEX bible_knowledge_posts_book ON bible_knowledge_posts(book, created_at, id);
        INSERT INTO bible_knowledge_posts (book, title, content, created_at, updated_at, created_by)
            SELECT book, CASE WHEN trim(summary) <> '' THEN summary ELSE '개요' END, content, updated_at, updated_at, updated_by
            FROM bible_knowledge ORDER BY book;
        DROP TABLE bible_knowledge;
        SQL);
}

/**
 * Generic rate-limit ledger: one row per counted request (an IP hash or email in `key`,
 * the endpoint family in `bucket`). Old rows are pruned as limits are checked.
 */
function migrate_v11(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE rate_hits (
            bucket TEXT NOT NULL,
            key TEXT NOT NULL,
            at INTEGER NOT NULL
        );
        CREATE INDEX rate_hits_idx ON rate_hits(bucket, key, at);
        SQL);
}

/**
 * 권별 QT: a member marks a day's QT (reused by book, at their own pace) done.
 * Kept apart from `checks` (which is 오늘 QT only); since v34 both count as a day done.
 * `date` is the qt_day's date (the content); `done_at` is when the member completed it.
 */
function migrate_v12(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE plan_checks (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date TEXT NOT NULL,
            done_at TEXT NOT NULL,
            PRIMARY KEY (user_id, date)
        );
        SQL);
}

/**
 * 주간 묵상 리포트: members an admin chose get a weekly email; report_sends records each
 * (member, week) once, claimed before sending so no week goes out twice. app_settings keeps
 * small site-wide values (the report's title and greeting).
 */
function migrate_v19(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN weekly_report INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE report_sends (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            week TEXT NOT NULL,
            status TEXT NOT NULL,
            at TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            html TEXT NOT NULL DEFAULT '',
            read_at TEXT,
            PRIMARY KEY (user_id, week)
        );
        CREATE TABLE app_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        SQL);
}

/** 이용 안내: a board anyone can read and admins write; pinned posts stay on top. */
function migrate_v18(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE guide_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            pinned INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
        );
        CREATE INDEX guide_posts_order ON guide_posts(pinned, created_at);
        SQL);
}

/**
 * 관리 > 호스팅: bytes visitors' browsers downloaded from this site, per server (KST) day.
 * An estimate (browsers report it), since the host offers no way to read its traffic counter.
 */
function migrate_v17(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE traffic_daily (
            day TEXT PRIMARY KEY,
            bytes INTEGER NOT NULL DEFAULT 0,
            reports INTEGER NOT NULL DEFAULT 0
        );
        SQL);
}

/**
 * New-heart alerts: hearts on notes get an ever-growing id (the implicit rowid can be
 * reused when the newest heart is taken back), and each member remembers the newest
 * heart they have seen. Hearts given before this start out seen, so nobody is flooded.
 */
function migrate_v16(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE note_likes_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL,
            UNIQUE (note_id, user_id)
        );
        INSERT INTO note_likes_new (note_id, user_id, created_at)
            SELECT note_id, user_id, created_at FROM note_likes ORDER BY created_at, rowid;
        DROP TABLE note_likes;
        ALTER TABLE note_likes_new RENAME TO note_likes;
        CREATE INDEX note_likes_user ON note_likes(user_id);
        ALTER TABLE users ADD COLUMN likes_seen_id INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET likes_seen_id = (SELECT COALESCE(MAX(id), 0) FROM note_likes);
        SQL);
}

/**
 * Hearts on comments, and the newest comment each member has seen in 내 기록 > 받은 댓글
 * (comment ids only grow, so a higher id is new; timestamps tie within a second).
 */
function migrate_v15(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN comments_seen_id INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE comment_likes (
            comment_id INTEGER NOT NULL REFERENCES note_comments(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL,
            PRIMARY KEY (comment_id, user_id)
        );
        CREATE INDEX comment_likes_user ON comment_likes(user_id);
        SQL);
}

/**
 * Comments on shared meditation/thanks notes. Shown only while the note is shared;
 * they go with the note (or the commenter's account) when either is deleted.
 */
function migrate_v14(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE note_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX note_comments_note ON note_comments(note_id, created_at, id);
        CREATE INDEX note_comments_user ON note_comments(user_id);
        SQL);
}

/**
 * 성경 지식 NEW: when a member last opened each book's posts. A book's newest post
 * written after that (and in the last few days) shows as NEW for them.
 */
function migrate_v13(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE kb_book_reads (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            book INTEGER NOT NULL CHECK (book BETWEEN 1 AND 66),
            read_at TEXT NOT NULL,
            PRIMARY KEY (user_id, book)
        );
        SQL);
}

/**
 * 성경 지식: one Markdown article per book of the Bible (1 = 창세기 … 66 = 요한계시록),
 * written by admins and readable by signed-in members.
 */
function migrate_v9(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE bible_knowledge (
            book INTEGER PRIMARY KEY CHECK (book BETWEEN 1 AND 66),
            summary TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL,
            updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
        );
        SQL);
}

/**
 * Forgot-password by email. The emailed temporary password is kept apart from the
 * real one (which keeps working), so a stranger requesting it can't lock anyone out.
 * password_reset_requests only rate-limits; the IP is stored as a daily-salted hash.
 */
function migrate_v8(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN temp_password_hash TEXT;
        ALTER TABLE users ADD COLUMN temp_password_expires INTEGER;
        CREATE TABLE password_reset_requests (
            email TEXT NOT NULL,
            ip TEXT NOT NULL,
            at INTEGER NOT NULL
        );
        CREATE INDEX password_reset_requests_email ON password_reset_requests(email, at);
        CREATE INDEX password_reset_requests_ip ON password_reset_requests(ip, at);
        SQL);
}

/**
 * Visitor country (ISO code looked up from the IP, which itself is not stored).
 * NULL = recorded before country tracking began; 'ZZ' = could not be resolved.
 */
function migrate_v7(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE visits ADD COLUMN country TEXT');
}

/**
 * Account management. token_version is bumped on a password change or reset so
 * every other session of that account is signed out; must_change_password marks
 * a temporary password issued by an admin. Deleted accounts' ids are retired so a
 * new signup can never inherit a session cookie that still points at an old id.
 */
function migrate_v6(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE retired_user_ids (id INTEGER PRIMARY KEY);
        SQL);
}

/** Hearts ("좋아요") on shared notes: one per person per note. */
function migrate_v5(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE note_likes (
            note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL,
            PRIMARY KEY (note_id, user_id)
        );
        CREATE INDEX note_likes_user ON note_likes(user_id);
        SQL);
}

/**
 * Meditation questions get their own fields (up to two per day). A trailing
 * "묵상 질문: ..." paragraph in existing commentary is moved into the first one.
 */
function migrate_v4(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE qt_days ADD COLUMN question1 TEXT NOT NULL DEFAULT '';
        ALTER TABLE qt_days ADD COLUMN question2 TEXT NOT NULL DEFAULT '';
        SQL);
    $update = $pdo->prepare('UPDATE qt_days SET commentary = ?, question1 = ? WHERE date = ?');
    foreach ($pdo->query('SELECT date, commentary FROM qt_days')->fetchAll() as $row) {
        $split = split_trailing_question((string) $row['commentary']);
        if ($split !== null) {
            $update->execute([$split[0], $split[1], $row['date']]);
        }
    }
}

/** [commentary without its last paragraph, question] when that paragraph starts with "묵상 질문:". */
function split_trailing_question(string $commentary): ?array
{
    $text = rtrim(str_replace("\r\n", "\n", $commentary));
    $paragraphs = preg_split('/\n\s*\n/', $text);
    $last = trim((string) end($paragraphs));
    if (count($paragraphs) < 2 || !preg_match('/^묵상\s*질문\s*[:：]\s*(.+)$/su', $last, $m)) {
        return null;
    }
    array_pop($paragraphs);
    return [implode("\n\n", $paragraphs), trim($m[1])];
}

function migrate_v3(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN last_seen_at TEXT;
        CREATE TABLE visits (
            id INTEGER PRIMARY KEY,
            day TEXT NOT NULL,
            at TEXT NOT NULL,
            visitor TEXT NOT NULL,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            device TEXT NOT NULL
        );
        CREATE INDEX visits_day ON visits(day);
        CREATE INDEX visits_visitor ON visits(visitor, at);
        CREATE INDEX visits_user ON visits(user_id, day);
        CREATE TABLE youtube_clicks (
            id INTEGER PRIMARY KEY,
            qt_date TEXT NOT NULL,
            day TEXT NOT NULL,
            at TEXT NOT NULL,
            visitor TEXT NOT NULL,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            action TEXT NOT NULL CHECK (action IN ('play', 'open'))
        );
        CREATE INDEX youtube_clicks_day ON youtube_clicks(day);
        CREATE INDEX youtube_clicks_qt ON youtube_clicks(qt_date);
        SQL);
}

function migrate_v2(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE qt_days ADD COLUMN youtube_url TEXT NOT NULL DEFAULT '';
        ALTER TABLE notes ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN last_login_at TEXT;
        CREATE INDEX notes_public_date ON notes(date, is_public);
        CREATE TABLE highlights (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date TEXT NOT NULL,
            line INTEGER NOT NULL,
            verse TEXT NOT NULL DEFAULT '',
            text TEXT NOT NULL,
            reference TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE (user_id, date, line)
        );
        CREATE INDEX highlights_user ON highlights(user_id, created_at);
        SQL);
}

function migrate_v1(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE users (
            id INTEGER PRIMARY KEY,
            email TEXT NOT NULL UNIQUE COLLATE NOCASE,
            name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            is_admin INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE TABLE qt_days (
            date TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT '',
            reference TEXT NOT NULL DEFAULT '',
            passage TEXT NOT NULL DEFAULT '',
            commentary TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL
        );
        CREATE TABLE notes (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date TEXT NOT NULL,
            kind TEXT NOT NULL CHECK (kind IN ('meditation', 'thanks')),
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX notes_user_date ON notes(user_id, date);
        CREATE TABLE checks (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            date TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (user_id, date)
        );
        CREATE TABLE login_failures (
            email TEXT NOT NULL,
            at INTEGER NOT NULL
        );
        CREATE INDEX login_failures_email ON login_failures(email, at);
        SQL);
    seed_sample_qt($pdo);
}

/** A few sample days so the site is not empty on first launch. Editable by an admin. */
function seed_sample_qt(PDO $pdo): void
{
    $samples = [
        ['2026-12-08', '부족함이 없는 삶', '시편 23:1-3 (개역한글)',
            "1 여호와는 나의 목자시니 내가 부족함이 없으리로다\n2 그가 나를 푸른 초장에 누이시며 쉴만한 물가으로 인도하시는도다\n3 내 영혼을 소생시키시고 자기 이름을 위하여 의의 길로 인도하시는도다",
            "다윗은 자신을 양으로, 하나님을 목자로 고백합니다. 양은 스스로 길을 찾거나 자신을 지킬 힘이 없는 연약한 존재입니다. \"부족함이 없으리로다\"라는 고백은 모든 것을 가졌다는 자랑이 아니라, 목자가 함께하시기에 필요한 것이 채워진다는 신뢰의 표현입니다.\n\n목자는 양을 푸른 초장과 쉴 만한 물가로 이끕니다. 쉼은 우리가 애써 얻어내는 것이 아니라 목자의 인도를 따를 때 주어지는 선물입니다. 바쁜 하루 속에서도 나를 멈추게 하시고 영혼을 새롭게 하시는 하나님의 손길을 기억합시다.\n\n묵상 질문: 오늘 내가 스스로 채우려고 애쓰는 '부족함'은 무엇인가요? 그것을 목자 되신 하나님께 맡겨 드릴 수 있을까요?"],
        ['2026-12-09', '참된 쉼으로의 초대', '마태복음 11:28-30 (개역한글)',
            "28 수고하고 무거운 짐 진 자들아 다 내게로 오라 내가 너희를 쉬게 하리라\n29 나는 마음이 온유하고 겸손하니 나의 멍에를 메고 내게 배우라 그리하면 너희 마음이 쉼을 얻으리니\n30 이는 내 멍에는 쉽고 내 짐은 가벼움이라 하시니라",
            "예수님은 지친 사람들을 꾸짖지 않으시고 \"내게로 오라\"고 부르십니다. 이 초대에는 조건이 없습니다. 무거운 짐을 진 그 모습 그대로 나아오면 됩니다.\n\n흥미롭게도 예수님은 짐을 모두 없애 주겠다고 하지 않으시고 '나의 멍에'를 메라고 하십니다. 멍에는 두 마리 소가 함께 메는 도구입니다. 주님과 함께 멍에를 멜 때, 삶의 무게를 혼자 감당하지 않아도 됩니다. 온유하고 겸손하신 주님께 배울 때 우리 마음은 참된 쉼을 얻습니다.\n\n묵상 질문: 내가 혼자 지고 있는 무거운 짐은 무엇인가요? 오늘 그 짐을 주님과 함께 지는 것은 어떤 모습일까요?"],
        ['2026-12-10', '염려 대신 감사의 기도', '빌립보서 4:6-7 (개역한글)',
            "6 아무 것도 염려하지 말고 다만 모든 일에 기도와 간구로 너희 구할 것을 감사함으로 하나님께 아뢰라\n7 그리하면 모든 지각에 뛰어난 하나님의 평강이 그리스도 예수 안에서 너희 마음과 생각을 지키시리라",
            "바울은 감옥에서 이 편지를 썼습니다. 염려할 이유가 누구보다 많았던 그가 \"아무 것도 염려하지 말라\"고 말할 수 있었던 것은 염려를 기도로 바꾸는 법을 알았기 때문입니다.\n\n기도는 상황을 바꾸기 전에 먼저 우리 마음을 바꿉니다. 특히 '감사함으로' 아뢰는 기도는 이미 받은 은혜를 돌아보게 하여 문제보다 크신 하나님을 바라보게 합니다. 그때 이해를 뛰어넘는 하나님의 평강이 마음과 생각을 지켜 줍니다.\n\n묵상 질문: 오늘 나를 붙잡고 있는 염려 한 가지를 감사와 함께 기도로 올려 드려 보세요."],
    ];
    $st = $pdo->prepare('INSERT INTO qt_days (date, title, reference, passage, commentary, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
    foreach ($samples as $s) {
        $st->execute([...$s, now()]);
    }
}

function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $dir = data_dir() . '/sessions';
    if (!is_dir($dir)) {
        mkdir($dir, 0700, true);
    }
    $lifetime = 60 * 60 * 24 * 30;
    ini_set('session.save_path', $dir);
    ini_set('session.gc_maxlifetime', (string) $lifetime);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('bqt_sid' . str_replace('-', '_', instance_suffix()));
    session_set_cookie_params([
        'lifetime' => $lifetime,
        'path' => '/',
        'secure' => (($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off')
            || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/**
 * 성경 지식 NEW per post: which posts each member has opened. Starts from what is known:
 * the post a member saw when last opening each book (its newest post then), and posts
 * the member wrote.
 */
function migrate_v20(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE kb_post_reads (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            post_id INTEGER NOT NULL REFERENCES bible_knowledge_posts(id) ON DELETE CASCADE,
            read_at TEXT NOT NULL,
            PRIMARY KEY (user_id, post_id)
        );
        INSERT OR IGNORE INTO kb_post_reads (user_id, post_id, read_at)
            SELECT r.user_id, (SELECT p.id FROM bible_knowledge_posts p WHERE p.book = r.book AND p.created_at <= r.read_at
                ORDER BY p.created_at DESC, p.id DESC LIMIT 1), r.read_at
            FROM kb_book_reads r
            WHERE EXISTS (SELECT 1 FROM bible_knowledge_posts p WHERE p.book = r.book AND p.created_at <= r.read_at);
        INSERT OR IGNORE INTO kb_post_reads (user_id, post_id, read_at)
            SELECT p.created_by, p.id, p.created_at FROM bible_knowledge_posts p
            WHERE p.created_by IS NOT NULL AND EXISTS (SELECT 1 FROM users u WHERE u.id = p.created_by);
        SQL);
}

/**
 * Admins may heart a shared note again and again (each tap one more heart and one more
 * notification for the writer): drop the one-heart-per-person rule. Members still get
 * one, kept by route_note_like. Ids stay as they are, since likes_seen_id points at them.
 */
function migrate_v21(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE note_likes_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        );
        INSERT INTO note_likes_new (id, note_id, user_id, created_at)
            SELECT id, note_id, user_id, created_at FROM note_likes ORDER BY id;
        DROP TABLE note_likes;
        ALTER TABLE note_likes_new RENAME TO note_likes;
        CREATE INDEX note_likes_note_user ON note_likes(note_id, user_id);
        CREATE INDEX note_likes_user ON note_likes(user_id);
        SQL);
}

/** Web Push: each device (browser) a member turned notifications on for. */
function migrate_v22(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE push_subs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            endpoint TEXT NOT NULL UNIQUE,
            p256dh TEXT NOT NULL,
            auth TEXT NOT NULL,
            user_agent TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            last_ok_at TEXT
        );
        CREATE INDEX push_subs_user ON push_subs(user_id);
        SQL);
}

/** Each member's time zone as last seen from the app ('' = not yet known: Asia/Seoul), for the weekly report's local send time. */
function migrate_v23(PDO $pdo): void
{
    $pdo->exec("ALTER TABLE users ADD COLUMN timezone TEXT NOT NULL DEFAULT ''");
}

/**
 * 공동체 (groups.php): groups, who is in them, and which groups each group-shared note went to
 * (notes.is_public = 2). share_default: where the notes a member shares go, 'group' or 'all' (NULL = not chosen: see share_scope()).
 */
function migrate_v28(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE member_groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL
        );
        CREATE TABLE group_members (
            group_id INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            added_at TEXT NOT NULL,
            PRIMARY KEY (group_id, user_id)
        ) WITHOUT ROWID;
        CREATE INDEX group_members_user ON group_members(user_id);
        CREATE TABLE note_groups (
            note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
            group_id INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
            PRIMARY KEY (note_id, group_id)
        ) WITHOUT ROWID;
        CREATE INDEX note_groups_group ON note_groups(group_id);
        ALTER TABLE users ADD COLUMN share_default TEXT;
        SQL);
}

/** 접속 통계: the operating system of a visit (OSES in handlers.php). NULL: recorded before this was kept. */
function migrate_v40(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE visits ADD COLUMN os TEXT');
}

/**
 * 배지: the last day (member's own date) an 연속 QT·개근 badge was given, so undoing and redoing that
 * day's QT doesn't celebrate it twice. share_cheered is raised to what was really shared (v31 stopped
 * at 10), so those 나눔 badges stay even if notes are deleted later.
 */
function migrate_v39(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN award_day TEXT NOT NULL DEFAULT '';
        UPDATE users SET share_cheered = MAX(share_cheered,
            (SELECT COUNT(*) FROM notes n WHERE n.user_id = users.id AND n.is_public <> 0));
        SQL);
}

/**
 * 카드 배치: where an admin put a prayer on its board, higher first; NULL = where it was written (its id).
 * Arranging only deals out again the places the cards already hold, so a new prayer always comes on top.
 */
function migrate_v38(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE prayers ADD COLUMN place INTEGER');
}

/** 오버레이 공지 and who has seen each. starts_at / ends_at ("YYYY-MM-DD HH:MM") are on each member's own clock. */
function migrate_v37(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE overlays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            image TEXT NOT NULL DEFAULT '',
            link TEXT NOT NULL DEFAULT '',
            link_label TEXT NOT NULL DEFAULT '',
            starts_at TEXT NOT NULL,
            ends_at TEXT NOT NULL,
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE overlay_views (
            overlay_id INTEGER NOT NULL REFERENCES overlays(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            seen_at TEXT NOT NULL,
            PRIMARY KEY (overlay_id, user_id)
        ) WITHOUT ROWID;
        SQL);
}

/**
 * 기도 방 NEW: the newest prayer each member has seen on each board. Members start out having seen what
 * was there at this change; someone who joins later has no row until they open the board (see new_prayer_groups).
 */
function migrate_v36(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE prayer_reads (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            group_id INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
            seen_id INTEGER NOT NULL,
            PRIMARY KEY (user_id, group_id)
        ) WITHOUT ROWID;
        INSERT INTO prayer_reads (user_id, group_id, seen_id)
            SELECT user_id, group_id, (SELECT COALESCE(MAX(id), 0) FROM prayers) FROM group_members;
        SQL);
}

/**
 * 다시 공개: a qt_days row with `source_date` opens that day's passage again on another date. It holds
 * no text of its own (so there is one passage to edit), while notes, hearts, highlights and completions
 * stay with the date they were made on. source_date always names an original, never another reopening.
 * Read passages through `qt_view`; write them to qt_days, on the original's row.
 */
function migrate_v35(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE qt_days ADD COLUMN source_date TEXT;
        CREATE INDEX qt_days_source ON qt_days(source_date) WHERE source_date IS NOT NULL;
        CREATE VIEW qt_view AS
            SELECT d.date, d.source_date, s.title, s.reference, s.passage, s.commentary, s.question1, s.question2,
                s.youtube_url, s.updated_at
            FROM qt_days d JOIN qt_days s ON s.date = COALESCE(d.source_date, d.date);
        SQL);
}

/**
 * The day each 권별 QT was actually done, where the member was, as `checks.done_on` (v27):
 * either kind makes that day a day done. Earlier ones: their KST time, in the member's last known zone.
 */
function migrate_v34(PDO $pdo): void
{
    $pdo->exec("ALTER TABLE plan_checks ADD COLUMN done_on TEXT NOT NULL DEFAULT ''");
    $rows = $pdo->query('SELECT p.user_id, p.date, p.done_at, u.timezone FROM plan_checks p JOIN users u ON u.id = p.user_id')->fetchAll(PDO::FETCH_ASSOC);
    $set = $pdo->prepare('UPDATE plan_checks SET done_on = ? WHERE user_id = ? AND date = ?');
    $server = new DateTimeZone(date_default_timezone_get());
    foreach ($rows as $r) {
        try {
            $zone = (string) $r['timezone'] !== '' ? new DateTimeZone($r['timezone']) : $server;
        } catch (Exception) {
            $zone = $server;
        }
        $at = new DateTimeImmutable($r['done_at'], $server);
        $set->execute([$at->setTimezone($zone)->format('Y-m-d'), $r['user_id'], $r['date']]);
    }
}

/** The language a member chose for menus and buttons: 'ko', 'en' or 'de'; NULL = not chosen. */
function migrate_v33(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE users ADD COLUMN lang TEXT');
}

/**
 * QT 완료 축하: the number of completions (오늘 QT + 권별 QT) up to which a member has been
 * celebrated. Members start at what they have done so far: past steps aren't celebrated late.
 */
function migrate_v32(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN qt_cheered INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET qt_cheered = (SELECT COUNT(*) FROM checks c WHERE c.user_id = users.id)
            + (SELECT COUNT(*) FROM plan_checks p WHERE p.user_id = users.id);
        SQL);
}

/**
 * 나눔 축하: the highest step (1st, 5th, 10th shared note) already celebrated, so none shows twice.
 * Members start at what they have shared so far: past steps aren't celebrated late.
 */
function migrate_v31(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        ALTER TABLE users ADD COLUMN share_cheered INTEGER NOT NULL DEFAULT 0;
        UPDATE users SET share_cheered = (
            SELECT CASE WHEN COUNT(*) >= 10 THEN 10 WHEN COUNT(*) >= 5 THEN 5 WHEN COUNT(*) >= 1 THEN 1 ELSE 0 END
            FROM notes n WHERE n.user_id = users.id AND n.is_public <> 0);
        SQL);
}

/** 공동체 기도제목. prayer_likes has no unique pair: an admin's every tap is a heart, as on notes. */
function migrate_v30(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE prayers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            group_id INTEGER NOT NULL REFERENCES member_groups(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            body TEXT NOT NULL,
            answered_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX prayers_group ON prayers(group_id, id);
        CREATE INDEX prayers_user ON prayers(user_id);
        CREATE TABLE prayer_likes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prayer_id INTEGER NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        );
        CREATE INDEX prayer_likes_prayer_user ON prayer_likes(prayer_id, user_id);
        CREATE INDEX prayer_likes_user ON prayer_likes(user_id);
        CREATE TABLE prayer_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prayer_id INTEGER NOT NULL REFERENCES prayers(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX prayer_comments_prayer ON prayer_comments(prayer_id, id);
        CREATE INDEX prayer_comments_user ON prayer_comments(user_id);
        SQL);
}

/** 처음 오신 분 안내: 1 = keep showing it to this member. Only new sign-ups start with it on. */
function migrate_v29(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE users ADD COLUMN show_welcome INTEGER NOT NULL DEFAULT 0');
}

/**
 * The day each 오늘 QT was actually done, where the member was (`date` is the passage's day).
 * Statistics, streaks and badges count these. Kept as a date so that travelling later
 * doesn't move past days. Earlier checks: their KST time, in the member's last known zone.
 */
function migrate_v27(PDO $pdo): void
{
    $pdo->exec("ALTER TABLE checks ADD COLUMN done_on TEXT NOT NULL DEFAULT ''");
    $rows = $pdo->query('SELECT c.user_id, c.date, c.created_at, u.timezone FROM checks c JOIN users u ON u.id = c.user_id')->fetchAll(PDO::FETCH_ASSOC);
    $set = $pdo->prepare('UPDATE checks SET done_on = ? WHERE user_id = ? AND date = ?');
    $server = new DateTimeZone(date_default_timezone_get());
    foreach ($rows as $r) {
        try {
            $zone = $r['timezone'] !== '' ? new DateTimeZone($r['timezone']) : $server;
        } catch (Exception) {
            $zone = $server;
        }
        $at = new DateTimeImmutable($r['created_at'], $server);
        $set->execute([$at->setTimezone($zone)->format('Y-m-d'), $r['user_id'], $r['date']]);
    }
}

/**
 * Hearts on 성경 지식 posts, like those on shared notes: a member gives one per post (kept by
 * route_knowledge_like), an admin one more with every tap, so there is no unique rule.
 */
function migrate_v26(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE kb_post_likes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            post_id INTEGER NOT NULL REFERENCES bible_knowledge_posts(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        );
        CREATE INDEX kb_post_likes_post_user ON kb_post_likes(post_id, user_id);
        CREATE INDEX kb_post_likes_user ON kb_post_likes(user_id);
        SQL);
}

/** 공지 예약: when a notice waits to be sent (server time); NULL once it has gone out. */
function migrate_v25(PDO $pdo): void
{
    $pdo->exec('ALTER TABLE notices ADD COLUMN scheduled_at TEXT');
}

/** 공지: admin messages to every member (notice.php), and who has opened each. */
function migrate_v24(PDO $pdo): void
{
    $pdo->exec(<<<'SQL'
        CREATE TABLE notices (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            link TEXT NOT NULL DEFAULT '',
            link_label TEXT NOT NULL DEFAULT '',
            sent_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            created_at TEXT NOT NULL,
            devices INTEGER NOT NULL DEFAULT 0,
            delivered INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE notice_reads (
            notice_id INTEGER NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            read_at TEXT NOT NULL,
            PRIMARY KEY (notice_id, user_id)
        ) WITHOUT ROWID;
        CREATE INDEX notice_reads_user ON notice_reads(user_id);
        SQL);
}
