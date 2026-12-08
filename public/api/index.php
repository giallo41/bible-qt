<?php
declare(strict_types=1);

define('BIBLEQT', true);
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/handlers.php';
require __DIR__ . '/lib/export.php';

handle_request();
