<?php
declare(strict_types=1);

if (!defined('BIBLEQT')) {
    http_response_code(404);
    exit;
}

// ---------- commentary images (admin upload) ----------
// Stored under <web root>/uploads/YYYY/MM/<random>.<ext> and referenced from the
// commentary Markdown by that relative path, so staging and production both work.
// JPEG/PNG/WebP are decoded and re-encoded with GD: that proves they are images,
// drops metadata such as GPS location, fixes phone rotation and shrinks big photos.
// GIFs are kept byte-for-byte (re-encoding would lose animation) after validation.

const IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const IMAGE_GIF_MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_MAX_PIXELS = 30_000_000;
const IMAGE_MAX_SIDE = 1600;

function uploads_root(): string
{
    return dirname(__DIR__, 2) . '/uploads';
}

function route_qt_image_upload(): void
{
    require_admin();
    $f = $_FILES['image'] ?? null;
    if (!is_array($f) || is_array($f['error'] ?? null)) {
        fail('이미지 파일을 선택해 주세요.');
    }
    if ($f['error'] === UPLOAD_ERR_INI_SIZE || $f['error'] === UPLOAD_ERR_FORM_SIZE || (int) $f['size'] > IMAGE_MAX_BYTES) {
        fail('이미지가 너무 커요. 15MB 이하로 올려 주세요.');
    }
    if ($f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) {
        fail('이미지를 올리지 못했어요. 다시 시도해 주세요.');
    }
    $info = @getimagesize($f['tmp_name']);
    $types = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_GIF => 'gif', IMAGETYPE_WEBP => 'webp'];
    if ($info === false || !isset($types[$info[2]])) {
        fail('JPG, PNG, GIF, WebP 이미지만 올릴 수 있어요.');
    }
    [$w, $h, $type] = $info;
    if ($w < 1 || $h < 1 || $w * $h > IMAGE_MAX_PIXELS) {
        fail('이미지 해상도가 너무 커요.');
    }
    $ext = $types[$type];

    $dir = uploads_root() . '/' . date('Y/m');
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
        fail('이미지를 저장하지 못했어요.', 500);
    }
    $name = bin2hex(random_bytes(10)) . '.' . $ext;
    $path = "$dir/$name";

    if ($type === IMAGETYPE_GIF) {
        if ((int) $f['size'] > IMAGE_GIF_MAX_BYTES) {
            fail('GIF는 5MB 이하로 올려 주세요.');
        }
        if (!move_uploaded_file($f['tmp_name'], $path)) {
            fail('이미지를 저장하지 못했어요.', 500);
        }
    } else {
        [$w, $h] = reencode_image($f['tmp_name'], $type, $path);
    }
    @chmod($path, 0644);
    json_out(['url' => 'uploads/' . date('Y/m') . '/' . $name, 'width' => $w, 'height' => $h]);
}

/** Decode, auto-rotate, shrink to IMAGE_MAX_SIDE and re-encode. Returns [width, height]. */
function reencode_image(string $src, int $type, string $dest): array
{
    $img = match ($type) {
        IMAGETYPE_JPEG => @imagecreatefromjpeg($src),
        IMAGETYPE_PNG => @imagecreatefrompng($src),
        IMAGETYPE_WEBP => @imagecreatefromwebp($src),
        default => false,
    };
    if ($img === false) {
        fail('이미지를 읽지 못했어요. 다른 파일로 시도해 주세요.');
    }
    if ($type === IMAGETYPE_JPEG && function_exists('exif_read_data')) {
        $orientation = (int) (@exif_read_data($src)['Orientation'] ?? 1);
        $rotated = match ($orientation) {
            3 => imagerotate($img, 180, 0),
            6 => imagerotate($img, -90, 0),
            8 => imagerotate($img, 90, 0),
            default => null,
        };
        if ($rotated) {
            imagedestroy($img);
            $img = $rotated;
        }
    }
    $w = imagesx($img);
    $h = imagesy($img);
    $scale = min(1, IMAGE_MAX_SIDE / max($w, $h));
    if ($scale < 1) {
        $nw = max(1, (int) round($w * $scale));
        $nh = max(1, (int) round($h * $scale));
        $dst = imagecreatetruecolor($nw, $nh);
        if ($type !== IMAGETYPE_JPEG) {
            imagealphablending($dst, false);
            imagesavealpha($dst, true);
            imagefill($dst, 0, 0, imagecolorallocatealpha($dst, 0, 0, 0, 127));
        }
        imagecopyresampled($dst, $img, 0, 0, 0, 0, $nw, $nh, $w, $h);
        imagedestroy($img);
        $img = $dst;
        [$w, $h] = [$nw, $nh];
    } elseif ($type !== IMAGETYPE_JPEG) {
        imagesavealpha($img, true);
    }
    $ok = match ($type) {
        IMAGETYPE_JPEG => imagejpeg($img, $dest, 85),
        IMAGETYPE_PNG => imagepng($img, $dest, 6),
        IMAGETYPE_WEBP => imagewebp($img, $dest, 85),
    };
    imagedestroy($img);
    if (!$ok) {
        @unlink($dest);
        fail('이미지를 저장하지 못했어요.', 500);
    }
    return [$w, $h];
}
