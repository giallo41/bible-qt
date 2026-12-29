<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * 주간 묵상 리포트: every Sunday at 07:00 in each member's own time zone (as last seen from
 * the app; Asia/Seoul until known), members an admin picked get an email about the week that
 * just ended (the previous Sunday–Saturday; sent 12/20 07:00 → 12/13–12/19), kept in
 * 메시지 수신함 with a push notification. The host has no cron, so
 * something must call POST ?r=report_cron (a GitHub Actions job does, every 30 minutes over
 * the weekend, since zones reach 07:00 at different hours); visits on those days also nudge
 * it. Sending is idempotent: report_sends claims each (member, week) before mailing, so
 * repeated or overlapping triggers never double-send.
 */

const REPORT_BATCH = 20;             // mails per trigger call (keeps one request short)
const REPORT_SEND_HOUR = 7;          // Sunday 07:00, each member's local time
const REPORT_SEND_WINDOW = 48 * 3600; // a week still unsent this long after that is skipped (no stale reports)
const REPORT_TEST_HOURLY = 10;       // admin test mails per hour
const REPORT_ACTS = [                // what a day can hold: label, colour, background
    'meditation' => ['묵상', '#3f6b55', '#e3ede6'],
    'thanks' => ['감사', '#7f5a1a', '#f8ecd2'],
    'shared' => ['나눔', '#a83f34', '#f9e3df'],
    'highlights' => ['하이라이트', '#6f5b0e', '#fbf0bd'],
    'comments' => ['댓글', '#3d5f86', '#e2ebf5'],
];
const REPORT_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const REPORT_TITLE_MAX = 60;
const REPORT_GREETING_MAX = 500;

function setting_get(string $key, string $default = ''): string
{
    $st = db()->prepare('SELECT value FROM app_settings WHERE key = ?');
    $st->execute([$key]);
    $v = $st->fetchColumn();
    return $v === false ? $default : (string) $v;
}

function setting_set(string $key, string $value): void
{
    db()->prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')->execute([$key, $value, now()]);
}

/** The admin's title and greeting for the mail, with {이름} filled in for one reader. */
function report_message(?array $user = null): array
{
    $fill = fn (string $s) => $user ? str_replace('{이름}', (string) $user['name'], $s) : $s;
    return ['title' => $fill(setting_get('report_title')), 'greeting' => $fill(setting_get('report_greeting'))];
}

/** Sunday of the week containing $date (Y-m-d). */
function report_week_sunday(string $date): string
{
    $d = new DateTimeImmutable($date);
    return $d->modify('-' . (int) $d->format('w') . ' days')->format('Y-m-d');
}

/** The week (Sun–Sat) a report covers: 'last' = the week that just ended, 'this' = Sunday through today. */
function report_range(string $which = 'last', ?string $today = null): array
{
    $today ??= server_today();
    $sunday = report_week_sunday($today);
    if ($which === 'this') {
        return [$sunday, $today];
    }
    $from = (new DateTimeImmutable($sunday))->modify('-7 days');
    return [$from->format('Y-m-d'), $from->modify('+6 days')->format('Y-m-d')];
}

function report_day_after(string $date): string
{
    return (new DateTimeImmutable($date))->modify('+1 day')->format('Y-m-d');
}

/** "12월 7일 (일)" */
function report_day_label(string $date, bool $weekday = true): string
{
    $d = new DateTimeImmutable($date);
    return (int) $d->format('n') . '월 ' . (int) $d->format('j') . '일' . ($weekday ? ' (' . REPORT_WEEKDAYS[(int) $d->format('w')] . ')' : '');
}

/** Book name from a QT reference: "시편 23:1-3 (개역한글)" → "시편", "요한1서 3장" → "요한1서". */
function report_book(string $reference): string
{
    $ref = trim($reference);
    if (preg_match('/^(\S+?)\s*\d/u', $ref, $m) || preg_match('/^(\S+)/u', $ref, $m)) {
        return $m[1];
    }
    return '기타';
}

/**
 * One member's activity in [$from, $to] (dates where the member is, inclusive), by when it
 * happened, never by the passage's date: the same days as 내 기록 > 통계.
 * Counts only, plus which passages and verses: the notes' own words stay out of the mail.
 */
function report_data(int $uid, string $from, string $to): array
{
    $db = db();
    // Times are stored in server time (KST): the member's own midnights, in those terms.
    $zone = member_zone($uid);
    $server = new DateTimeZone(date_default_timezone_get());
    $midnight = fn (string $day) => (new DateTimeImmutable($day . ' 00:00:00', $zone))->setTimezone($server)->format('Y-m-d H:i:s');
    $lo = $midnight($from);
    $hi = $midnight(report_day_after($to));
    $q = function (string $sql, array $p = []) use ($db, $uid, $lo, $hi): array {
        $st = $db->prepare($sql);
        $st->execute(array_merge([$uid, $lo, $hi], $p));
        return $st->fetchAll();
    };
    $one = fn (string $sql) => (int) ($q($sql)[0]['n'] ?? 0);

    $days = [];
    for ($d = $from; $d <= $to; $d = report_day_after($d)) {
        $days[$d] = ['date' => $d, 'meditation' => 0, 'thanks' => 0, 'shared' => 0, 'highlights' => 0, 'comments' => 0, 'qt' => [], 'plan' => [], 'notes' => []];
    }
    $bump = function (string $at, string $key) use (&$days, $zone): void {
        $d = local_day($at, $zone);
        if (isset($days[$d])) {
            $days[$d][$key]++;
        }
    };

    $notes = $q(<<<'SQL'
        SELECT n.kind, n.date, n.is_public, n.created_at, q.reference, q.title
        FROM notes n LEFT JOIN qt_view q ON q.date = n.date
        WHERE n.user_id = ? AND n.created_at >= ? AND n.created_at < ?
        ORDER BY n.created_at
        SQL);
    $meditations = [];
    $thanks = ['count' => 0, 'shared' => 0];
    $medShared = 0;
    foreach ($notes as $n) {
        $bump($n['created_at'], $n['kind']);
        if ($n['is_public']) {
            $bump($n['created_at'], 'shared');
        }
        if ($n['kind'] === 'meditation') {
            $meditations[] = [
                'date' => $n['date'],
                'written' => local_day($n['created_at'], $zone),
                'reference' => (string) ($n['reference'] ?? ''),
                'title' => (string) ($n['title'] ?? ''),
                'shared' => (bool) $n['is_public'],
            ];
            $medShared += $n['is_public'] ? 1 : 0;
            $d = local_day($n['created_at'], $zone);
            if (isset($days[$d])) {
                $days[$d]['notes'][] = ['reference' => (string) ($n['reference'] ?? ''), 'date' => $n['date']];
            }
        } else {
            $thanks['count']++;
            $thanks['shared'] += $n['is_public'] ? 1 : 0;
        }
    }

    $hl = $q(<<<'SQL'
        SELECT date, verse, text, reference, created_at FROM highlights
        WHERE user_id = ? AND created_at >= ? AND created_at < ?
        ORDER BY date, line
        SQL);
    $books = [];
    foreach ($hl as $h) {
        $bump($h['created_at'], 'highlights');
        $book = report_book((string) $h['reference']);
        $books[$book] ??= ['book' => $book, 'count' => 0, 'verses' => []];
        $books[$book]['count']++;
        if (count($books[$book]['verses']) < 2) {
            $books[$book]['verses'][] = [
                'reference' => (string) $h['reference'],
                'verse' => (string) $h['verse'],
                'text' => report_clip(trim((string) $h['text']), 90),
            ];
        }
    }
    usort($books, fn ($a, $b) => $b['count'] <=> $a['count'] ?: strcmp($a['book'], $b['book']));

    foreach ($q('SELECT created_at FROM note_comments WHERE user_id = ? AND created_at >= ? AND created_at < ?') as $c) {
        $bump($c['created_at'], 'comments');
    }
    $commentsWritten = array_sum(array_column($days, 'comments'));
    $commentsReceived = $one(<<<'SQL'
        SELECT COUNT(*) AS n FROM note_comments c JOIN notes n ON n.id = c.note_id
        WHERE n.user_id = ? AND c.created_at >= ? AND c.created_at < ? AND c.user_id != n.user_id
        SQL);
    $heartsNotes = $one(<<<'SQL'
        SELECT COUNT(*) AS n FROM note_likes l JOIN notes n ON n.id = l.note_id
        WHERE n.user_id = ? AND l.created_at >= ? AND l.created_at < ? AND l.user_id != n.user_id
        SQL);
    $heartsComments = $one(<<<'SQL'
        SELECT COUNT(*) AS n FROM comment_likes l JOIN note_comments c ON c.id = l.comment_id
        WHERE c.user_id = ? AND l.created_at >= ? AND l.created_at < ? AND l.user_id != c.user_id
        SQL);

    // 오늘 QT 완료: on the day each was ticked, whichever day's passage it was.
    $checks = $q(<<<'SQL'
        SELECT c.date, c.created_at, q.reference FROM checks c LEFT JOIN qt_view q ON q.date = c.date
        WHERE c.user_id = ? AND c.created_at >= ? AND c.created_at < ?
        ORDER BY c.created_at, c.date
        SQL);
    foreach ($checks as $c) {
        $d = local_day($c['created_at'], $zone);
        if (isset($days[$d])) {
            $days[$d]['qt'][] = ['reference' => (string) ($c['reference'] ?? ''), 'date' => $c['date']];
        }
    }
    // 권별 QT: the passages finished, on the day each was finished.
    $plan = $q(<<<'SQL'
        SELECT p.date, p.done_at, q.reference, q.title FROM plan_checks p LEFT JOIN qt_view q ON q.date = p.date
        WHERE p.user_id = ? AND p.done_at >= ? AND p.done_at < ?
        ORDER BY p.done_at, p.date
        SQL);
    foreach ($plan as $p) {
        $d = local_day($p['done_at'], $zone);
        if (isset($days[$d])) {
            $days[$d]['plan'][] = ['reference' => (string) ($p['reference'] ?? ''), 'title' => (string) ($p['title'] ?? ''), 'date' => $p['date']];
        }
    }
    // A day the member read the Word: 오늘 QT or 권별 QT.
    $readDays = count(array_filter($days, 'report_read_day'));

    return [
        'from' => $from,
        'to' => $to,
        'qt_done' => count($checks),
        'plan_done' => count($plan),
        'read_days' => $readDays,
        'meditations' => $meditations,
        'meditation_shared' => $medShared,
        'thanks' => $thanks,
        'highlights' => count($hl),
        'highlight_books' => array_values($books),
        'comments_written' => $commentsWritten,
        'comments_received' => $commentsReceived,
        'hearts' => $heartsNotes + $heartsComments,
        'hearts_notes' => $heartsNotes,
        'hearts_comments' => $heartsComments,
        'days' => array_values($days),
    ];
}

function report_read_day(array $day): bool
{
    return $day['qt'] || $day['plan'];
}

/** What the member read on a day: 오늘 QT, 권별 QT, and any other passage they wrote 묵상 on. */
function report_day_passages(array $day): array
{
    $out = [];
    foreach (['qt' => '오늘 QT', 'plan' => '권별 QT', 'notes' => '묵상한 본문'] as $k => $source) {
        foreach ($day[$k] as $p) {
            $out[$p['date']] ??= ['reference' => $p['reference'] !== '' ? $p['reference'] : report_day_label($p['date']) . ' 본문', 'source' => $source];
        }
    }
    return array_values($out);
}

/** The headline numbers only, for "지난주 대비". */
function report_totals(array $d): array
{
    return [
        'read_days' => $d['read_days'],
        'plan' => $d['plan_done'],
        'meditation' => count($d['meditations']),
        'thanks' => $d['thanks']['count'],
        'highlights' => $d['highlights'],
        'comments_written' => $d['comments_written'],
        'comments_received' => $d['comments_received'],
        'hearts' => $d['hearts'],
    ];
}

function report_subject(array $user, string $from, string $to, bool $test = false): string
{
    $title = report_message($user)['title'];
    return ($test ? '[테스트] ' : '') . '[BibleQT] '
        . ($title !== '' ? $title : $user['name'] . '님의 주간 묵상 리포트 (' . report_day_label($from, false) . ' ~ ' . report_day_label($to, false) . ')');
}

function report_clip(string $s, int $chars): string
{
    if (preg_match('/^.{' . $chars . '}(?=.)/us', $s, $m)) {
        return $m[0] . '…';
    }
    return $s;
}

function h_(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * The mail itself: inline styles and tables only (Gmail and Outlook drop <style>, SVG and
 * scripts), light colours, ≤600px wide.
 */
function report_html(array $user, array $d, ?array $prev, bool $test = false, bool $inbox = false): string
{
    $font = "font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;word-break:keep-all;overflow-wrap:break-word;";
    $ink = '#2a2622';
    $muted = '#7a7066';
    $pale = '#91867a';
    $line = '#ece5d9';
    $green = '#3f6b55';
    $red = '#b4483c';
    $site = site_url();
    $now = report_totals($d);
    $table = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="';
    $dayColor = fn (int $wd): string => $wd === 0 ? $red : ($wd === 6 ? '#4a6fa5' : $muted);

    $section = fn (string $title, string $body, string $note = '') => '<tr><td style="padding:26px 22px 0;">'
        . '<div style="font-size:17px;font-weight:700;color:' . $ink . ';margin-bottom:' . ($note !== '' ? '2px' : '12px') . ';">' . $title . '</div>'
        . ($note !== '' ? '<div style="font-size:13px;color:' . $muted . ';margin-bottom:12px;">' . $note . '</div>' : '')
        . $body . '</td></tr>';

    // 이번 주 달력: the seven days (an admin's look at the current week ends early), then what was
    // read and done on each.
    $strip = '';
    for ($i = 0; $i < 7; $i++) {
        $w = (new DateTimeImmutable($d['from']))->modify("+{$i} days");
        $read = isset($d['days'][$i]) && report_read_day($d['days'][$i]);
        $strip .= '<td width="14%" align="center" style="padding:0;">'
            . '<div style="font-size:12px;font-weight:700;color:' . $dayColor($i) . ';padding-bottom:5px;">' . REPORT_WEEKDAYS[$i] . '</div>'
            . '<div style="width:34px;height:34px;line-height:34px;border-radius:17px;margin:0 auto;font-size:15px;font-weight:700;'
            . ($read ? 'background:' . $green . ';color:#ffffff;' : 'background:#f4f0e8;color:' . $pale . ';') . '">' . $w->format('j') . '</div>'
            . '<div style="font-size:12px;line-height:18px;height:18px;color:' . $green . ';">' . ($read ? '✓' : '&nbsp;') . '</div></td>';
    }
    $rows = '';
    foreach ($d['days'] as $day) {
        $w = new DateTimeImmutable($day['date']);
        $wd = (int) $w->format('w');
        $refs = implode('', array_map(fn ($p) => '<div style="font-size:15px;font-weight:600;color:' . $ink . ';line-height:1.6;">' . h_($p['reference'])
            . ' <span style="font-size:12px;font-weight:400;color:' . $muted . ';white-space:nowrap;">' . $p['source'] . '</span></div>', report_day_passages($day)));
        $chips = '';
        foreach (REPORT_ACTS as $k => [$label, $color, $back]) {
            if ($day[$k] > 0) {
                $chips .= '<span style="display:inline-block;margin:4px 2px 0 0;padding:0 7px;border-radius:6px;background:' . $back . ';color:' . $color
                    . ';font-size:12px;font-weight:700;line-height:19px;white-space:nowrap;">' . $label . ($day[$k] > 1 ? ' ' . $day[$k] : '') . '</span> ';
            }
        }
        $rows .= '<tr><td width="46" valign="top" style="border-top:1px solid ' . $line . ';padding:11px 0;font-size:13px;font-weight:700;color:' . $dayColor($wd) . ';line-height:22px;white-space:nowrap;">'
            . REPORT_WEEKDAYS[$wd] . ' ' . $w->format('j') . '</td><td valign="top" style="border-top:1px solid ' . $line . ';padding:10px 0 12px;">'
            . ($refs . $chips !== '' ? $refs . ($chips !== '' ? '<div>' . $chips . '</div>' : '')
                : '<div style="font-size:13px;color:' . $pale . ';line-height:24px;">쉬어 간 날이에요</div>') . '</td></tr>';
    }
    $calendar = $table . 'table-layout:fixed;"><tr>' . $strip . '</tr></table>' . $table . 'margin-top:8px;">' . $rows . '</table>';

    // The week in numbers, each against the week before.
    $tile = function (string $label, string $value, string $k, string $sub = '') use ($prev, $now, $ink, $muted, $green, $red): string {
        $diff = $prev === null ? 0 : $now[$k] - $prev[$k];
        return '<td width="33%" valign="top" style="padding:4px;"><div style="background:#faf8f4;border-radius:14px;padding:12px 4px;text-align:center;">'
            . '<div style="font-size:12px;color:' . $muted . ';">' . $label . '</div>'
            . '<div style="font-size:22px;font-weight:700;color:' . $ink . ';line-height:1.35;">' . $value . '</div>'
            . '<div style="font-size:12px;color:' . $muted . ';line-height:1.5;">' . ($sub !== '' ? $sub : '&nbsp;') . '</div>'
            . ($prev === null ? '' : '<div style="font-size:12px;font-weight:700;line-height:1.5;color:' . ($diff > 0 ? $green : ($diff < 0 ? $red : $muted)) . ';">'
                . ($diff === 0 ? '지난주와 같음' : ($diff > 0 ? '▲' : '▼') . abs($diff)) . '</div>')
            . '</div></td>';
    };
    $shared = fn (int $n) => $n ? '공유 ' . $n : '';
    $tiles = $table . '"><tr>' . $tile('묵상', (string) $now['meditation'], 'meditation', $shared($d['meditation_shared']))
        . $tile('감사', (string) $now['thanks'], 'thanks', $shared($d['thanks']['shared']))
        . $tile('하이라이트', (string) $now['highlights'], 'highlights', '구절') . '</tr><tr>'
        . $tile('쓴 댓글', (string) $now['comments_written'], 'comments_written')
        . $tile('받은 댓글', (string) $now['comments_received'], 'comments_received')
        . $tile('받은 하트', '<span style="font-size:17px;color:' . $red . ';">&#9829;&#65038;</span> ' . $now['hearts'], 'hearts') . '</tr></table>'
        . ($prev === null ? '' : '<div style="font-size:12px;color:' . $muted . ';text-align:center;margin-top:6px;">▲▼는 지난주와 비교한 수예요.</div>');

    // 마음에 새긴 말씀: a few of the highlighted verses.
    $verses = '';
    foreach (array_slice(array_merge(...array_column($d['highlight_books'], 'verses')), 0, 5) as $v) {
        $verses .= '<div style="background:#fcf6df;border-radius:12px;padding:12px 14px;margin-top:8px;">'
            . '<div style="font-size:14px;color:' . $ink . ';line-height:1.7;">' . h_($v['text']) . '</div>'
            . '<div style="font-size:12px;color:#7d682a;margin-top:4px;">' . h_($v['reference'] . ($v['verse'] !== '' ? ' · ' . $v['verse'] . '절' : '')) . '</div></div>';
    }
    $books = array_map(fn ($b) => h_($b['book']) . ' ' . $b['count'] . '구절', array_slice($d['highlight_books'], 0, 3));
    $more = count($d['highlight_books']) - count($books);
    $bookNote = implode(', ', $books) . ($more > 0 ? ' 외 ' . $more . '권' : '') . '에 하이라이트했어요.';

    $range = report_day_label($d['from']) . ' ~ ' . report_day_label($d['to']);
    $quiet = array_sum($now) === 0;
    // The admin's own words: a headline in place of the usual one, and a note above the calendar.
    $msg = report_message($user);
    $bar = '';
    for ($i = 0; $i < 7; $i++) {
        $bar .= '<td style="padding:0 2px;"><div style="height:8px;border-radius:4px;background:' . ($i < $d['read_days'] ? '#f3cf7a' : '#5d8570') . ';font-size:0;line-height:0;">&nbsp;</div></td>';
    }
    $head = '<tr><td style="background:' . $green . ';border-radius:' . ($test ? '0' : '16px 16px 0 0') . ';padding:26px 24px 24px;color:#ffffff;">'
        . '<div style="font-size:13px;font-weight:700;color:#cfe0d5;">✝&#65038; BibleQT · 주간 묵상 리포트</div>'
        . '<div style="font-size:23px;font-weight:700;color:#ffffff;margin-top:8px;line-height:1.4;">' . h_($msg['title'] !== '' ? $msg['title'] : $user['name'] . '님의 한 주') . '</div>'
        . '<div style="font-size:14px;color:#cfe0d5;margin-top:2px;line-height:1.5;">' . ($msg['title'] !== '' ? h_($user['name']) . '님의 한 주 · ' : '')
        . '<span style="white-space:nowrap;">' . h_($range) . '</span></div>'
        . '<div style="font-size:15px;color:#ffffff;margin:18px 0 8px;">'
        . ($d['read_days'] ? '7일 중 <span style="font-size:24px;font-weight:700;color:#f3cf7a;">' . $d['read_days'] . '일</span> 말씀을 읽었어요' : '새 한 주, 말씀으로 다시 시작해 보세요') . '</div>'
        . $table . 'table-layout:fixed;"><tr>' . $bar . '</tr></table></td></tr>';
    $greeting = $msg['greeting'] !== ''
        ? '<div style="background:#f3f7f4;border-left:4px solid ' . $green . ';border-radius:0 14px 14px 0;padding:18px;font-size:15px;color:' . $ink . ';line-height:1.8;">'
            . nl2br(h_($msg['greeting']), false) . '</div>'
        : '<div style="font-size:15px;color:' . $ink . ';line-height:1.7;">'
            . ($quiet ? '이번 주는 조용히 지나갔네요. 오늘의 말씀이 기다리고 있어요.'
                : '한 주 동안 말씀 앞에 머문 시간을 정리해 드려요. 수고 많으셨어요.') . '</div>';

    $html = '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<meta name="color-scheme" content="light only"><title>주간 묵상 리포트</title></head>'
        . '<body style="margin:0;padding:0;background:#f6f3ed;' . $font . '">'
        . $table . 'table-layout:fixed;background:#f6f3ed;"><tr><td align="center" style="padding:' . ($inbox ? '0' : '24px 12px') . ';">'
        . $table . 'max-width:600px;table-layout:fixed;background:#ffffff;border-radius:16px;' . $font . '">'
        . ($test ? '<tr><td style="background:#f6ead3;color:#7a5a1e;font-size:13px;padding:10px 24px;border-radius:16px 16px 0 0;">관리자 테스트 메일이에요. 실제 리포트와 같은 내용입니다.</td></tr>' : '')
        . $head
        . '<tr><td style="padding:20px 22px 0;">' . $greeting . '</td></tr>'
        . $section('이번 주 달력', $calendar)
        . '<tr><td style="padding:22px 18px 0;">' . $tiles . '</td></tr>'
        . ($verses !== '' ? $section('마음에 새긴 말씀', $verses, $bookNote) : '')
        // The copy kept in 내 기록 > 메시지 수신함 is shown in a sandboxed frame: no links there.
        . ($inbox ? '<tr><td style="padding:22px 22px 24px;font-size:12px;color:' . $muted . ';line-height:1.7;">'
            . '매주 일요일 오전 ' . REPORT_SEND_HOUR . '시(현지 시간)에 메일로 보내 드린 리포트를 여기에도 보관해요.</td></tr>'
        : '<tr><td align="center" style="padding:28px 22px 20px;">'
        . '<a href="' . h_($site . '#me/inbox') . '" style="display:inline-block;background:' . $green . ';color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 26px;border-radius:999px;">내 기록에서 자세히 보기</a>'
        . '</td></tr>'
        . '<tr><td style="padding:16px 22px 24px;font-size:12px;color:' . $muted . ';line-height:1.7;border-top:1px solid ' . $line . ';">'
        . '관리자가 선택한 회원에게 매주 일요일 오전 ' . REPORT_SEND_HOUR . '시(현지 시간)에 보내 드리는 리포트예요. 묵상·감사 글의 내용은 담지 않아요.<br>'
        . '지난 리포트는 BibleQT의 내 기록 &gt; 메시지 수신함에서 다시 볼 수 있어요.<br>'
        . '더 이상 받고 싶지 않으시면 이 메일에 답장으로 알려 주세요.<br>'
        . '<a href="' . h_($site) . '" style="color:' . $muted . ';">' . h_(preg_replace('~^https://~', '', rtrim($site, '/'))) . '</a>'
        . '</td></tr>')
        . '</table></td></tr></table></body></html>';
    return $html;
}

/** The text part, for mail apps that don't show HTML. */
function report_text(array $user, array $d, bool $test = false): string
{
    $t = report_totals($d);
    $lines = [];
    if ($test) {
        $lines[] = '(관리자 테스트 메일)';
        $lines[] = '';
    }
    $msg = report_message($user);
    if ($msg['title'] !== '') {
        $lines[] = $msg['title'];
    }
    $lines[] = $user['name'] . '님의 주간 묵상 리포트';
    $lines[] = report_day_label($d['from']) . ' ~ ' . report_day_label($d['to']);
    $lines[] = '';
    if ($msg['greeting'] !== '') {
        $lines[] = $msg['greeting'];
        $lines[] = '';
    }
    $lines[] = "말씀 읽은 날 {$t['read_days']}일 (오늘 QT {$d['qt_done']} · 권별 QT {$d['plan_done']}편) · 묵상 {$t['meditation']} · 감사 {$t['thanks']} · 하이라이트 {$t['highlights']}";
    $lines[] = "댓글: 쓴 {$d['comments_written']} · 받은 {$d['comments_received']} · 받은 하트 {$t['hearts']}";
    $lines[] = '';
    $lines[] = '[이번 주 달력]';
    foreach ($d['days'] as $day) {
        $did = array_map(fn ($p) => $p['reference'] . ' (' . $p['source'] . ')', report_day_passages($day));
        foreach (REPORT_ACTS as $k => [$label]) {
            if ($day[$k] > 0) {
                $did[] = $label . ' ' . $day[$k];
            }
        }
        $lines[] = '- ' . report_day_label($day['date']) . ': ' . ($did ? implode(' · ', $did) : '쉬어 간 날');
    }
    if ($d['highlight_books']) {
        $lines[] = '';
        $lines[] = '[마음에 새긴 말씀]';
        foreach ($d['highlight_books'] as $b) {
            $lines[] = '- ' . $b['book'] . ' ' . $b['count'] . '구절';
        }
    }
    $lines[] = '';
    $lines[] = '내 기록: ' . site_url() . '#me/inbox';
    $lines[] = '더 이상 받고 싶지 않으시면 이 메일에 답장으로 알려 주세요.';
    return implode("\n", $lines);
}

/** Builds and mails one member's report; true when the mail was handed to the mail server. */
/** This week's data and the week before's totals (for the 지난주보다 lines). */
function report_build(array $user, string $from, string $to): array
{
    $d = report_data((int) $user['id'], $from, $to);
    $pf = (new DateTimeImmutable($from))->modify('-7 days')->format('Y-m-d');
    $prev = report_totals(report_data((int) $user['id'], $pf, (new DateTimeImmutable($pf))->modify('+6 days')->format('Y-m-d')));
    return [$d, $prev];
}

function report_send(array $user, string $from, string $to, ?string $mailTo = null, bool $test = false, ?array $built = null): bool
{
    [$d, $prev] = $built ?? report_build($user, $from, $to);
    // A recurring mail should say how to stop it: Gmail shows this as its own 수신 거부 link,
    // and spam filters look for it.
    $unsubscribe = 'List-Unsubscribe: <mailto:' . CONTACT_TO . '?subject=' . rawurlencode('주간 리포트 수신 거부 (' . $user['email'] . ')') . '>';
    return send_mail($mailTo ?? $user['email'], report_subject($user, $from, $to, $test),
        report_text($user, $d, $test), CONTACT_TO, report_html($user, $d, $prev, $test), [$unsubscribe]);
}

/** The inbox list's title: the admin's title for that week, or the default. */
function report_inbox_title(array $user): string
{
    $msg = report_message($user);
    return $msg['title'] !== '' ? $msg['title'] : $user['name'] . '님의 주간 묵상 리포트';
}

/** The zone a member was last seen in. */
function member_zone(int $uid): DateTimeZone
{
    $st = db()->prepare('SELECT timezone FROM users WHERE id = ?');
    $st->execute([$uid]);
    return report_zone((string) $st->fetchColumn());
}

/** The date a stored (KST) time fell on in a zone. */
function local_day(string $at, DateTimeZone $zone): string
{
    return (new DateTimeImmutable($at, new DateTimeZone(date_default_timezone_get())))->setTimezone($zone)->format('Y-m-d');
}

/** A member's zone (Asia/Seoul when unknown or no longer valid). */
function report_zone(string $name): DateTimeZone
{
    try {
        return new DateTimeZone($name !== '' ? $name : date_default_timezone_get());
    } catch (Exception) {
        return new DateTimeZone(date_default_timezone_get());
    }
}

/**
 * The latest week (its Sunday) whose report fell due by $now in a zone, and when: the
 * Sunday after that week, at 07:00 local.
 */
function report_due_week(string $zone, DateTimeImmutable $now): array
{
    $tz = report_zone($zone);
    $local = $now->setTimezone($tz);
    $due = (new DateTimeImmutable(report_week_sunday($local->format('Y-m-d')), $tz))->setTime(REPORT_SEND_HOUR, 0);
    if ($local < $due) {
        $due = $due->modify('-7 days');
    }
    return [$due->modify('-7 days')->format('Y-m-d'), $due];
}

/** Chosen members whose week is due now and not yet sent, with that week. */
function report_pending(DateTimeImmutable $now): array
{
    $db = db();
    $sent = $db->prepare("SELECT 1 FROM report_sends WHERE user_id = ? AND week = ? AND status <> 'test'");
    $out = [];
    foreach ($db->query('SELECT id, name, email, timezone FROM users WHERE weekly_report = 1 ORDER BY id') as $u) {
        [$week, $due] = report_due_week((string) $u['timezone'], $now);
        if ($now->getTimestamp() - $due->getTimestamp() >= REPORT_SEND_WINDOW) {
            continue;
        }
        $sent->execute([$u['id'], $week]);
        if ($sent->fetchColumn() === false) {
            $out[] = $u + ['week' => $week];
        }
    }
    return $out;
}

/** Seconds until the next chosen member's Sunday 07:00, so the scheduled job can wait for it; null = no one chosen. */
function report_next_in(DateTimeImmutable $now): ?int
{
    $next = null;
    foreach (db()->query('SELECT DISTINCT timezone FROM users WHERE weekly_report = 1')->fetchAll(PDO::FETCH_COLUMN) as $zone) {
        $at = report_due_week((string) $zone, $now)[1]->modify('+7 days')->getTimestamp(); // 07:00 local, also across a clock change
        $next = min($next ?? $at, $at);
    }
    return $next === null ? null : $next - $now->getTimestamp();
}

/**
 * Sends what is due: each chosen member's past week once their Sunday 07:00 has come (within
 * REPORT_SEND_WINDOW). Each (member, week) is claimed first, so overlapping triggers can't
 * both send. Returns what happened. $now can be given for tests.
 */
function report_run(int $limit = REPORT_BATCH, ?DateTimeImmutable $now = null): array
{
    $now ??= new DateTimeImmutable('now');
    $db = db();
    $out = ['sent' => 0, 'failed' => 0, 'pending' => 0, 'weeks' => []];
    foreach (array_slice(report_pending($now), 0, $limit) as $u) {
        $from = $u['week'];
        $to = (new DateTimeImmutable($from))->modify('+6 days')->format('Y-m-d');
        // A test copy in the inbox gives way to the real report; a real claim never does.
        $claim = $db->prepare(<<<'SQL'
            INSERT INTO report_sends (user_id, week, status, at) VALUES (?, ?, 'sending', ?)
            ON CONFLICT (user_id, week) DO UPDATE SET status = 'sending', at = excluded.at, read_at = NULL
            WHERE report_sends.status = 'test'
            SQL);
        $claim->execute([$u['id'], $from, now()]);
        if ($claim->rowCount() === 0) {
            continue; // another trigger has it
        }
        $ok = false;
        try {
            // Kept in 내 기록 > 메시지 수신함 first, so the member has it even if the mail fails.
            $built = report_build($u, $from, $to);
            $inboxTitle = report_inbox_title($u);
            $db->prepare('UPDATE report_sends SET title = ?, html = ? WHERE user_id = ? AND week = ?')
                ->execute([$inboxTitle, report_html($u, $built[0], $built[1], false, true), $u['id'], $from]);
            push_report_arrived((int) $u['id'], $inboxTitle);
            $ok = report_send($u, $from, $to, null, false, $built);
        } catch (Throwable $e) {
            error_log('weekly report for user ' . $u['id'] . ': ' . $e->getMessage());
        }
        $db->prepare('UPDATE report_sends SET status = ?, at = ? WHERE user_id = ? AND week = ?')
            ->execute([$ok ? 'sent' : 'failed', now(), $u['id'], $from]);
        $out[$ok ? 'sent' : 'failed']++;
        $out['weeks'][$from] = true;
    }
    $out['weeks'] = array_keys($out['weeks']);
    $out['pending'] = count(report_pending($now));
    return $out;
}

/**
 * Visits from Sunday to Wednesday (KST) nudge the run too, in case a scheduled call was late
 * or missed: Sunday 07:00 comes between Sunday 02:00 and Monday 04:00 KST around the world,
 * and the window runs two days past it.
 */
function report_nudge(): void
{
    try {
        if (in_array((int) date('w'), [0, 1, 2, 3], true)) {
            report_run(5);
        }
    } catch (Throwable $e) {
        error_log('weekly report nudge: ' . $e->getMessage());
    }
}

// ---------- routes ----------

/** Public and harmless: it only sends what is due and not yet sent. */
function route_report_cron(): void
{
    rate_limit('report_cron', ip_hash(), 30, 3600, '요청이 너무 많아요.');
    $out = report_run();
    json_out($out + ['next_in' => report_next_in(new DateTimeImmutable('now'))]);
}

function route_admin_report(): void
{
    require_admin();
    [$from, $to] = report_range('last');
    $db = db();
    $members = $db->query(<<<'SQL'
        SELECT u.id, u.name, u.email, u.is_admin, u.weekly_report, u.last_seen_at, u.timezone,
            (SELECT s.week FROM report_sends s WHERE s.user_id = u.id AND s.status <> 'test' ORDER BY s.week DESC LIMIT 1) AS last_week,
            (SELECT s.status FROM report_sends s WHERE s.user_id = u.id AND s.status <> 'test' ORDER BY s.week DESC LIMIT 1) AS last_status,
            (SELECT s.at FROM report_sends s WHERE s.user_id = u.id AND s.status <> 'test' ORDER BY s.week DESC LIMIT 1) AS last_at
        FROM users u ORDER BY u.weekly_report DESC, u.is_admin DESC, u.name COLLATE NOCASE
        SQL)->fetchAll();
    // The coming Sunday 07:00 (KST); once it is past, the one after.
    [, $lastDue] = report_due_week('', new DateTimeImmutable('now'));
    $next = $lastDue->modify('+7 days')->format('Y-m-d');
    json_out([
        'last_week' => ['from' => $from, 'to' => $to],
        'message' => report_message() + ['max_title' => REPORT_TITLE_MAX, 'max_greeting' => REPORT_GREETING_MAX],
        'next_send' => $next,
        'send_hour' => REPORT_SEND_HOUR,
        // last_at is KST, as stored. last_local: the same moment where the member is, outside Korean time only.
        'members' => array_map(function ($r) {
            $zone = report_zone((string) $r['timezone']);
            $at = $r['last_at'] === null ? null : new DateTimeImmutable($r['last_at']);
            $away = $at !== null && $zone->getOffset($at) !== $at->getOffset();
            return [
                'id' => (int) $r['id'],
                'is_admin' => (bool) $r['is_admin'],
                'weekly_report' => (bool) $r['weekly_report'],
                'timezone' => $zone->getName(),
                'last_local' => $away ? $at->setTimezone($zone)->format('Y-m-d H:i:s') : null,
            ] + $r;
        }, $members),
    ]);
}

function route_admin_report_set(): void
{
    require_admin();
    $in = input();
    $ids = array_values(array_unique(array_map('intval', (array) ($in['ids'] ?? [$in['id'] ?? 0]))));
    if (!$ids || count($ids) > 1000) {
        fail('회원을 골라 주세요.');
    }
    $on = !empty($in['on']) ? 1 : 0;
    $st = db()->prepare('UPDATE users SET weekly_report = ? WHERE id = ?');
    foreach ($ids as $id) {
        $st->execute([$on, $id]);
    }
    json_out(['ok' => true]);
}

/** The title and greeting every chosen member sees at the top (blank = the default wording). */
function route_admin_report_message(): void
{
    require_admin();
    $in = input();
    $title = trim(preg_replace('/\s+/u', ' ', (string) ($in['title'] ?? '')));
    $greeting = trim(str_replace(["\r\n", "\r"], "\n", (string) ($in['greeting'] ?? '')));
    $greeting = preg_replace("/\n{3,}/", "\n\n", $greeting);
    if (mb_strlen($title) > REPORT_TITLE_MAX) {
        fail('제목은 ' . REPORT_TITLE_MAX . '자까지 쓸 수 있어요.');
    }
    if (mb_strlen($greeting) > REPORT_GREETING_MAX) {
        fail('인사말은 ' . REPORT_GREETING_MAX . '자까지 쓸 수 있어요.');
    }
    setting_set('report_title', $title);
    setting_set('report_greeting', $greeting);
    json_out(['message' => report_message() + ['max_title' => REPORT_TITLE_MAX, 'max_greeting' => REPORT_GREETING_MAX]]);
}

function report_target(): array
{
    $id = (int) ($_GET['id'] ?? input()['id'] ?? 0);
    $st = db()->prepare('SELECT id, name, email FROM users WHERE id = ?');
    $st->execute([$id]);
    return $st->fetch() ?: fail('회원을 찾을 수 없습니다.', 404);
}

function report_which(): string
{
    return (($_GET['week'] ?? input()['week'] ?? 'last') === 'this') ? 'this' : 'last';
}

function route_admin_report_preview(): void
{
    require_admin();
    $u = report_target();
    [$from, $to] = report_range(report_which());
    $d = report_data((int) $u['id'], $from, $to);
    $pf = (new DateTimeImmutable($from))->modify('-7 days')->format('Y-m-d');
    $prev = report_totals(report_data((int) $u['id'], $pf, (new DateTimeImmutable($pf))->modify('+6 days')->format('Y-m-d')));
    json_out(['subject' => report_subject($u, $from, $to), 'html' => report_html($u, $d, $prev), 'from' => $from, 'to' => $to]);
}

/** Mails a member's report to an address the admin gives (their own by default), marked as a test. */
function route_admin_report_test(): void
{
    $admin = require_admin();
    $u = report_target();
    $to = trim((string) (input()['to'] ?? '')) ?: $admin['email'];
    if (!filter_var($to, FILTER_VALIDATE_EMAIL) || strlen($to) > 254) {
        fail('받을 이메일 주소를 확인해 주세요.');
    }
    rate_limit('report_test', (string) $admin['id'], REPORT_TEST_HOURLY, 3600, '테스트 메일은 1시간에 ' . REPORT_TEST_HOURLY . '번까지 보낼 수 있어요.');
    [$from, $wto] = report_range(report_which());
    $built = report_build($u, $from, $wto);
    if (!report_send($u, $from, $wto, $to, true, $built)) {
        fail('메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.', 502);
    }
    // The member's 메시지 수신함 gets the test copy too (marked 테스트), so the whole flow can be
    // checked. It never replaces a real report of that week, and the real one replaces it.
    $st = db()->prepare(<<<'SQL'
        INSERT INTO report_sends (user_id, week, status, at, title, html, read_at) VALUES (?, ?, 'test', ?, ?, ?, NULL)
        ON CONFLICT (user_id, week) DO UPDATE SET at = excluded.at, title = excluded.title, html = excluded.html, read_at = NULL
        WHERE report_sends.status = 'test'
        SQL);
    $title = '[테스트] ' . report_inbox_title($u);
    $st->execute([$u['id'], $from, now(), $title, report_html($u, $built[0], $built[1], true, true)]);
    $inbox = $st->rowCount() > 0;
    if ($inbox) {
        push_report_arrived((int) $u['id'], $title);
    }
    json_out(['ok' => true, 'to' => $to, 'inbox' => $inbox, 'name' => $u['name']]);
}

// ---------- 내 기록 > 메시지 수신함 ----------

/** Unopened messages in the inbox: weekly reports and 공지. */
function count_new_reports(int $uid): int
{
    $st = db()->prepare("SELECT COUNT(*) FROM report_sends WHERE user_id = ? AND html <> '' AND read_at IS NULL");
    $st->execute([$uid]);
    return (int) $st->fetchColumn() + count_new_notices($uid);
}

function route_my_reports(): void
{
    $u = require_user();
    $st = db()->prepare(<<<'SQL'
        SELECT week, title, at, read_at IS NULL AS is_new FROM report_sends
        WHERE user_id = ? AND html <> '' ORDER BY week DESC LIMIT 200
        SQL);
    $st->execute([$u['id']]);
    $rows = array_map(fn ($r) => [
        'week' => $r['week'],
        'to' => (new DateTimeImmutable($r['week']))->modify('+6 days')->format('Y-m-d'),
        'title' => $r['title'],
        'at' => $r['at'],
        'is_new' => (bool) $r['is_new'],
    ], $st->fetchAll());
    json_out([
        'reports' => $rows,
        'notices' => my_notices((int) $u['id']),
        'overlays' => array_map(fn ($o) => array_intersect_key($o, ['id' => 1, 'at' => 1, 'title' => 1, 'image' => 1]), my_overlays((int) $u['id'])),
    ]);
}

/** One kept report; opening it marks it read. */
function route_my_report(): void
{
    $u = require_user();
    $week = $_GET['week'] ?? '';
    if (!is_string($week) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $week)) {
        fail('리포트를 찾을 수 없습니다.');
    }
    $st = db()->prepare("SELECT week, title, at, html FROM report_sends WHERE user_id = ? AND week = ? AND html <> ''");
    $st->execute([$u['id'], $week]);
    $r = $st->fetch();
    if (!$r) {
        fail('리포트를 찾을 수 없습니다.', 404);
    }
    db()->prepare('UPDATE report_sends SET read_at = ? WHERE user_id = ? AND week = ? AND read_at IS NULL')
        ->execute([now(), $u['id'], $week]);
    json_out([
        'week' => $r['week'],
        'to' => (new DateTimeImmutable($r['week']))->modify('+6 days')->format('Y-m-d'),
        'title' => $r['title'],
        'at' => $r['at'],
        'html' => $r['html'],
        'new_reports' => count_new_reports((int) $u['id']),
    ]);
}
