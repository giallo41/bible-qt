<?php
declare(strict_types=1);

define('BIBLEQT', true);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/groups.php';
require __DIR__ . '/lib/prayers.php';
require __DIR__ . '/lib/handlers.php';
require __DIR__ . '/lib/export.php';
require __DIR__ . '/lib/images.php';
require __DIR__ . '/lib/knowledge.php';
require __DIR__ . '/lib/guide.php';
require __DIR__ . '/lib/report.php';
require __DIR__ . '/lib/push.php';
require __DIR__ . '/lib/notice.php';
require __DIR__ . '/lib/overlay.php';

handle_request();
