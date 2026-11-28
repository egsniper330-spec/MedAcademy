<?php

declare(strict_types=1);

namespace MedAcademy\Controllers;

use MedAcademy\Database\Database;
use MedAcademy\Http\ApiException;
use MedAcademy\Http\Request;
use MedAcademy\Services\AuditService;
use MedAcademy\Services\AuthService;
use MedAcademy\Services\MfaService;
use MedAcademy\Services\RateLimitService;

/**
 * Two-step verification endpoints.
 *  - /auth/mfa/enroll/start|confirm : BEFORE a session exists (password re-checked), used when
 *    enforcement stops an unenrolled admin at sign-in.
 *  - /auth/mfa/status|setup|confirm : signed-in staff (how an account enrolls while enforcement is off).
 *  - /admin/mfa/reset               : super admin clears another admin's 2FA.
 */
final class MfaController
{
    private function label(array $account): string
    {
        return (string) ($account['email'] ?? $account['phone'] ?? $account['id']);
    }

    public function enrollStart(Request $request): array
    {
        $account = (new AuthService())->accountForMfaEnrollment($request, $request->json());
        return (new MfaService())->start((string) $account['id'], $this->label($account));
    }

    public function enrollConfirm(Request $request): array
    {
        $account = (new AuthService())->accountForMfaEnrollment($request, $request->json());
        $userId = (string) $account['id'];
        RateLimitService::forKey('mfa_code', $userId, 8, 300);
        $codes = (new MfaService())->confirm($userId, (string) ($request->json()['code'] ?? ''));
        AuditService::write($userId, 'security_event', ['event' => 'mfa_enrolled'], $request->clientIp());
        return ['enrolled' => true, 'recovery_codes' => $codes];
    }

    public function status(Request $request): array
    {
        $role = (string) $request->user['role'];
        return (new MfaService())->status((string) $request->user['id']) + ['applies' => MfaService::appliesTo($role)];
    }

    public function setup(Request $request): array
    {
        $this->assertStaff($request);
        $userId = (string) $request->user['id'];
        $row = Database::instance()->row('SELECT email, phone FROM users WHERE id = ?', [$userId]) ?? [];
        return (new MfaService())->start($userId, $this->label($row + ['id' => $userId]));
    }

    public function confirm(Request $request): array
    {
        $this->assertStaff($request);
        $userId = (string) $request->user['id'];
        RateLimitService::forKey('mfa_code', $userId, 8, 300);
        $codes = (new MfaService())->confirm($userId, (string) ($request->json()['code'] ?? ''));
        AuditService::write($userId, 'security_event', ['event' => 'mfa_enrolled'], $request->clientIp());
        return ['enrolled' => true, 'recovery_codes' => $codes];
    }

    public function reset(Request $request): array
    {
        $target = (string) ($request->json()['user_id'] ?? '');
        if ($target === '') {
            throw new ApiException(422, 'user_id is required');
        }
        (new MfaService())->reset($target);
        AuditService::write((string) $request->user['id'], 'security_event', ['event' => 'mfa_reset', 'target_user_id' => $target], $request->clientIp());
        return ['reset' => true];
    }

    private function assertStaff(Request $request): void
    {
        if (!MfaService::appliesTo((string) $request->user['role'])) {
            throw new ApiException(403, 'Two-step verification is for admin accounts.');
        }
    }
}
