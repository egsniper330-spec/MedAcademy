<?php

declare(strict_types=1);

/**
 * Emergency: remove two-step verification from ONE account (lost phone and recovery codes).
 * The account can sign in with its password again and (if enforcement is on) re-enrolls.
 * Usage: php scripts/mfa-reset.php <email-or-phone>
 */

require __DIR__ . '/../src/bootstrap.php';

use MedAcademy\Database\Database;
use MedAcademy\Services\AuthService;
use MedAcademy\Services\MfaService;
use MedAcademy\Services\AuditService;

$id = $argv[1] ?? '';
if ($id === '') {
    fwrite(STDERR, "usage: php scripts/mfa-reset.php <email-or-phone>\n");
    exit(2);
}
$account = (new AuthService())->resolveIdentifier($id);
if ($account === null) {
    fwrite(STDERR, "no such account\n");
    exit(1);
}
(new MfaService())->reset((string) $account['id']);
AuditService::write((string) $account['id'], 'security_event', ['event' => 'mfa_reset_by_operator']);
echo "two-step verification removed for the account (role {$account['role']})\n";
