<?php
declare(strict_types=1);
defined('BIBLEQT') or exit;

/*
 * "내 기록" export: a member's meditation/thanks notes as a real Excel (.xlsx)
 * or Word (.docx) file. Both formats are zip packages of XML parts, written
 * here with ZipArchive so no third-party library is needed.
 */

const EXPORT_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const NOTE_SHARE_LABELS = [SHARE_NONE => '나만 보기', SHARE_GROUP => '공동체 공유', SHARE_ALL => '전체 공유'];
const EXPORT_KINDS = ['meditation' => '묵상', 'thanks' => '감사'];

/** Text safe for an XML text node (drops characters XML 1.0 forbids). */
function xml_text(string $s): string
{
    $s = preg_replace('/[^\x{9}\x{A}\x{D}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $s) ?? '';
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

function export_weekday(string $date): string
{
    return EXPORT_WEEKDAYS[(int) date('w', strtotime($date))];
}

function export_long_date(string $date): string
{
    [$y, $m, $d] = array_map('intval', explode('-', $date));
    return "{$y}년 {$m}월 {$d}일 (" . export_weekday($date) . ')';
}

/** Build the package in a temp file and stream it as a download. */
function send_zip_package(array $parts, string $filename, string $mime, string $asciiStem = 'BibleQT_notes'): never
{
    $tmp = tempnam(data_dir(), 'export');
    $zip = new ZipArchive();
    if ($tmp === false || $zip->open($tmp, ZipArchive::OVERWRITE) !== true) {
        fail('파일을 만들지 못했어요. 잠시 후 다시 시도해 주세요.', 500);
    }
    foreach ($parts as $name => $xml) {
        $zip->addFromString($name, $xml);
    }
    $zip->close();

    $ascii = $asciiStem . '_' . date('Ymd') . '.' . pathinfo($filename, PATHINFO_EXTENSION);
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . filesize($tmp));
    header("Content-Disposition: attachment; filename=\"{$ascii}\"; filename*=UTF-8''" . rawurlencode($filename));
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    readfile($tmp);
    unlink($tmp);
    exit;
}

// ---------- Excel ----------

/** Column letter for a 0-based index (enough for A–Z). */
function xlsx_col(int $i): string
{
    return chr(65 + $i);
}

function xlsx_cell(int $col, int $row, string|int $value, int $style = 0): string
{
    $ref = xlsx_col($col) . $row;
    $s = $style ? " s=\"{$style}\"" : '';
    if (is_int($value)) {
        return "<c r=\"{$ref}\"{$s}><v>{$value}</v></c>";
    }
    // Inline strings are never evaluated as formulas, so note text like "=..." stays text.
    return "<c r=\"{$ref}\"{$s} t=\"inlineStr\"><is><t xml:space=\"preserve\">" . xml_text($value) . '</t></is></c>';
}

/** Notes as spreadsheet rows. */
function notes_xlsx(array $notes): array
{
    $columns = [
        ['날짜', 12], ['요일', 6], ['종류', 7], ['말씀 제목', 22], ['본문 범위', 24],
        ['내용', 70, true], ['공개', 11], ['좋아요', 8], ['작성 시각', 17], ['수정 시각', 17],
    ];
    $rows = array_map(fn ($note) => [
        $note['date'],
        export_weekday($note['date']),
        EXPORT_KINDS[$note['kind']] ?? $note['kind'],
        (string) ($note['title'] ?? ''),
        (string) ($note['reference'] ?? ''),
        $note['body'],
        NOTE_SHARE_LABELS[$note['is_public']] ?? '나만 보기',
        (int) $note['like_count'],
        substr($note['created_at'], 0, 16),
        $note['updated_at'] !== $note['created_at'] ? substr($note['updated_at'], 0, 16) : '',
    ], $notes);
    return build_xlsx('묵상·감사 기록', $columns, $rows);
}

/** Highlighted verses as spreadsheet rows. */
function highlights_xlsx(array $highlights): array
{
    $columns = [
        ['날짜', 12], ['요일', 6], ['말씀 제목', 22], ['본문 범위', 24], ['절', 6], ['구절', 70, true], ['하이라이트한 시각', 17],
    ];
    $rows = array_map(fn ($h) => [
        $h['date'],
        export_weekday($h['date']),
        (string) ($h['title'] ?? ''),
        (string) ($h['reference'] ?? ''),
        $h['verse'] === '' ? '' : (int) $h['verse'],
        $h['text'],
        substr($h['created_at'], 0, 16),
    ], $highlights);
    return build_xlsx('하이라이트', $columns, $rows);
}

/**
 * One-sheet workbook: a green header row (frozen, with a filter) and one row per
 * entry. $columns are [label, width, wrap?]; values are strings or ints.
 */
function build_xlsx(string $sheetName, array $columns, array $data): array
{
    $rows = [];
    $cells = '';
    foreach ($columns as $i => [$label]) {
        $cells .= xlsx_cell($i, 1, $label, 1);
    }
    $rows[] = "<row r=\"1\">{$cells}</row>";
    foreach ($data as $n => $values) {
        $r = $n + 2;
        $cells = '';
        foreach ($values as $i => $v) {
            $cells .= xlsx_cell($i, $r, $v, empty($columns[$i][2]) ? 2 : 3);
        }
        $rows[] = "<row r=\"{$r}\">{$cells}</row>";
    }
    $lastCol = xlsx_col(count($columns) - 1);
    $lastRow = count($data) + 1;
    $last = $lastCol . $lastRow;
    $sheetXml = xml_text($sheetName);
    $cols = '';
    foreach ($columns as $i => [, $width]) {
        $c = $i + 1;
        $cols .= "<col min=\"{$c}\" max=\"{$c}\" width=\"{$width}\" customWidth=\"1\"/>";
    }

    $sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
        . '<sheetFormatPr defaultRowHeight="18"/>'
        . "<cols>{$cols}</cols>"
        . '<sheetData>' . implode('', $rows) . '</sheetData>'
        . "<autoFilter ref=\"A1:{$last}\"/>"
        . '</worksheet>';

    $styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/><family val="2"/></font>'
        . '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/><family val="2"/></font></fonts>'
        . '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
        . '<fill><patternFill patternType="solid"><fgColor rgb="FF3F6B55"/><bgColor indexed="64"/></patternFill></fill></fills>'
        . '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>'
        . '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE7DFD2"/></bottom><diagonal/></border></borders>'
        . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        . '<cellXfs count="4">'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        . '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>'
        . '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
        . '</cellXfs>'
        . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        . '</styleSheet>';

    return [
        '[Content_Types].xml' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            . '</Types>',
        '_rels/.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>',
        'xl/workbook.xml' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . "<sheets><sheet name=\"{$sheetXml}\" sheetId=\"1\" r:id=\"rId1\"/></sheets>"
            . "<definedNames><definedName name=\"_xlnm._FilterDatabase\" localSheetId=\"0\" hidden=\"1\">'{$sheetXml}'!\$A\$1:\${$lastCol}\${$lastRow}</definedName></definedNames>"
            . '</workbook>',
        'xl/_rels/workbook.xml.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            . '</Relationships>',
        'xl/worksheets/sheet1.xml' => $sheet,
        'xl/styles.xml' => $styles,
    ];
}

// ---------- Word ----------

function docx_run(string $text, string $props = ''): string
{
    // Line breaks inside a note become <w:br/> so the paragraph keeps its shape.
    $lines = explode("\n", $text);
    $out = '';
    foreach ($lines as $i => $line) {
        if ($i > 0) {
            $out .= '<w:br/>';
        }
        $out .= '<w:t xml:space="preserve">' . xml_text($line) . '</w:t>';
    }
    return '<w:r>' . ($props !== '' ? "<w:rPr>{$props}</w:rPr>" : '') . $out . '</w:r>';
}

function docx_para(string $runs, string $style = '', string $pProps = ''): string
{
    $ppr = ($style !== '' ? "<w:pStyle w:val=\"{$style}\"/>" : '') . $pProps;
    return '<w:p>' . ($ppr !== '' ? "<w:pPr>{$ppr}</w:pPr>" : '') . $runs . '</w:p>';
}

/** Title block: heading, "who · how many · date range", and when it was downloaded. */
function docx_header(string $title, string $author, array $items): string
{
    $range = $items ? export_long_date($items[0]['date']) . ' ~ ' . export_long_date(end($items)['date']) : '';
    return docx_para(docx_run($title), 'Title')
        . docx_para(docx_run("{$author} · " . count($items) . '개' . ($range !== '' ? " · {$range}" : '')), 'Subtitle')
        . docx_para(docx_run('BibleQT에서 ' . date('Y년 n월 j일 H:i') . '에 내려받음'), 'Subtitle');
}

/** Date heading plus the day's scripture line, emitted when the date changes. */
function docx_date_heading(array $item, ?string &$currentDate): string
{
    if ($item['date'] === $currentDate) {
        return '';
    }
    $currentDate = $item['date'];
    $out = docx_para(docx_run(export_long_date($item['date'])), 'Heading1');
    $scripture = implode(' · ', array_filter([(string) ($item['title'] ?? ''), (string) ($item['reference'] ?? '')]));
    return $scripture !== '' ? $out . docx_para(docx_run($scripture), 'Scripture') : $out;
}

function notes_docx(array $notes, string $author, string $kindLabel): array
{
    $body = docx_header("나의 {$kindLabel} 기록", $author, $notes);
    $currentDate = null;
    foreach ($notes as $note) {
        $body .= docx_date_heading($note, $currentDate);
        $meta = array_filter([
            substr($note['created_at'], 11, 5),
            NOTE_SHARE_LABELS[$note['is_public']] ?? '나만 보기',
            $note['like_count'] > 0 ? "좋아요 {$note['like_count']}" : '',
        ]);
        $body .= docx_para(
            docx_run('[' . (EXPORT_KINDS[$note['kind']] ?? $note['kind']) . '] ', '<w:b/><w:color w:val="3F6B55"/>')
            . docx_run(implode(' · ', $meta), '<w:color w:val="7B7266"/><w:sz w:val="18"/>'),
            'NoteMeta',
        );
        $body .= docx_para(docx_run($note['body']), 'NoteBody');
    }
    if (!$notes) {
        $body .= docx_para(docx_run('아직 작성한 기록이 없어요.'));
    }
    return docx_package($body);
}

function highlights_docx(array $highlights, string $author): array
{
    $body = docx_header('나의 하이라이트', $author, $highlights);
    $currentDate = null;
    foreach ($highlights as $h) {
        $body .= docx_date_heading($h, $currentDate);
        $body .= docx_para(
            ($h['verse'] !== '' ? docx_run("{$h['verse']}. ", '<w:b/><w:color w:val="3F6B55"/>') : '')
            . docx_run($h['text']),
            'Verse',
        );
    }
    if (!$highlights) {
        $body .= docx_para(docx_run('아직 하이라이트한 구절이 없어요.'));
    }
    return docx_package($body);
}

/** A Word package around a document body, with the shared BibleQT styles. */
function docx_package(string $body): array
{
    $font = '<w:rFonts w:ascii="Malgun Gothic" w:eastAsia="맑은 고딕" w:hAnsi="Malgun Gothic" w:cs="Malgun Gothic"/>';
    $style = fn (string $id, string $name, string $ppr, string $rpr) =>
        "<w:style w:type=\"paragraph\" w:customStyle=\"1\" w:styleId=\"{$id}\"><w:name w:val=\"{$name}\"/><w:basedOn w:val=\"Normal\"/>"
        . "<w:pPr>{$ppr}</w:pPr><w:rPr>{$rpr}</w:rPr></w:style>";
    $styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        . "<w:docDefaults><w:rPrDefault><w:rPr>{$font}<w:sz w:val=\"22\"/><w:lang w:val=\"ko-KR\" w:eastAsia=\"ko-KR\"/></w:rPr></w:rPrDefault>"
        . '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
        . '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
        . '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="2A2622"/><w:sz w:val="40"/></w:rPr></w:style>'
        . '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:color w:val="7B7266"/><w:sz w:val="19"/></w:rPr></w:style>'
        . '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="80"/>'
        . '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="E7DFD2"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="3F6B55"/><w:sz w:val="28"/></w:rPr></w:style>'
        . $style('Scripture', '말씀', '<w:keepNext/><w:spacing w:after="120"/>', '<w:i/><w:color w:val="7B7266"/><w:sz w:val="20"/>')
        . $style('NoteMeta', '기록 정보', '<w:keepNext/><w:spacing w:before="160" w:after="40"/>', '<w:sz w:val="20"/>')
        . $style('NoteBody', '기록 내용', '<w:spacing w:after="120" w:line="320" w:lineRule="auto"/><w:ind w:left="200"/>', '')
        . $style('Verse', '하이라이트 구절',
            '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="B8893B"/></w:pBdr>'
            . '<w:shd w:val="clear" w:color="auto" w:fill="FBF3DC"/><w:spacing w:before="80" w:after="80" w:line="340" w:lineRule="auto"/><w:ind w:left="240" w:right="120"/>',
            '<w:rFonts w:ascii="Batang" w:eastAsia="바탕" w:hAnsi="Batang"/><w:sz w:val="23"/>')
        . '</w:styles>';

    $document = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
        . $body
        . '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1440" w:left="1300" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>'
        . '</w:body></w:document>';

    return [
        '[Content_Types].xml' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            . '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
            . '</Types>',
        '_rels/.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
            . '</Relationships>',
        'word/_rels/document.xml.rels' => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            . '</Relationships>',
        'word/document.xml' => $document,
        'word/styles.xml' => $styles,
    ];
}

// ---------- route ----------

function route_export_notes(): void
{
    $u = require_user();
    $format = $_GET['format'] ?? '';
    if (!in_array($format, ['xlsx', 'docx'], true)) {
        fail('지원하지 않는 형식입니다.');
    }
    $kind = $_GET['kind'] ?? '';
    $sql = <<<'SQL'
        SELECT n.date, n.kind, n.body, n.is_public, n.created_at, n.updated_at, q.title, q.reference,
            (SELECT COUNT(*) FROM note_likes l WHERE l.note_id = n.id) AS like_count
        FROM notes n LEFT JOIN qt_days q ON q.date = n.date
        WHERE n.user_id = ?
        SQL;
    $params = [$u['id']];
    if (isset(EXPORT_KINDS[$kind])) {
        $sql .= ' AND n.kind = ?';
        $params[] = $kind;
    }
    $st = db()->prepare($sql . ' ORDER BY n.date, n.created_at, n.id');
    $st->execute($params);
    $notes = array_map(fn ($n) => ['like_count' => (int) $n['like_count'], 'is_public' => (int) $n['is_public']] + $n, $st->fetchAll());

    $kindLabel = EXPORT_KINDS[$kind] ?? '묵상·감사';
    $base = 'BibleQT_' . str_replace('·', '', $kindLabel) . '기록_' . date('Ymd');
    if ($format === 'xlsx') {
        send_zip_package(notes_xlsx($notes), "{$base}.xlsx",
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }
    send_zip_package(notes_docx($notes, $u['name'], $kindLabel), "{$base}.docx",
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

function route_export_highlights(): void
{
    $u = require_user();
    $format = $_GET['format'] ?? 'xlsx';
    if (!in_array($format, ['xlsx', 'docx'], true)) {
        fail('지원하지 않는 형식입니다.');
    }
    $st = db()->prepare(<<<'SQL'
        SELECT h.date, h.verse, h.text, h.reference AS hl_reference, h.created_at, q.title, q.reference
        FROM highlights h LEFT JOIN qt_days q ON q.date = h.date
        WHERE h.user_id = ?
        ORDER BY h.date, h.line
        SQL);
    $st->execute([$u['id']]);
    // Prefer the reference saved with the highlight; fall back to the day's current one.
    $rows = array_map(fn ($h) => ['reference' => $h['hl_reference'] !== '' ? $h['hl_reference'] : $h['reference']] + $h, $st->fetchAll());
    $base = 'BibleQT_하이라이트_' . date('Ymd');
    if ($format === 'xlsx') {
        send_zip_package(highlights_xlsx($rows), "{$base}.xlsx",
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'BibleQT_highlights');
    }
    send_zip_package(highlights_docx($rows, $u['name']), "{$base}.docx",
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'BibleQT_highlights');
}
