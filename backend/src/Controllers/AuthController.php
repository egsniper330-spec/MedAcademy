<?php

declare(strict_types=1);

namespace MedAcademy\Controllers;

use MedAcademy\Auth\Password;
use MedAcademy\Database\Database;
use MedAcademy\Http\ApiException;
use MedAcademy\Http\Request;
use MedAcademy\Services\AuthService;
use MedAcademy\Services\FeatureFlagService;
use MedAcademy\Services\RateLimitService;
use MedAcademy\Services\AuditService;
use MedAcademy\Utils\Uuid;
use MedAcademy\Validation\Validator;

final class AuthController
{
    public function __construct(private readonly AuthService $auth = new AuthService())
    {
    }

    public function register(Request $request): array
    {
        $v = Validator::make($request->json(), [
            'password' => ['required', 'string', 'min:8'],
        ]);
        $v->throwIfInvalid();
        return $this->auth->register($request, $request->json());
    }

    public function login(Request $request): array
    {
        $v = Validator::make($request->json(), [
            'password' => ['required', 'string'],
        ]);
        $v->throwIfInvalid();
        return $this->auth->login($request, $request->json());
    }

    /**
     * POST /portal/auth/login — staff-only web portal sign-in.
     *
     * Same credential, status, device and audit pipeline as the mobile login;
     * the ONLY difference is the server-side role allow-list, evaluated before
     * a session is issued. Students receive HTTP 403 and no token.
     */
    public function portalLogin(Request $request): array
    {
        $v = Validator::make($request->json(), [
            'password' => ['required', 'string'],
        ]);
        $v->throwIfInvalid();
        return $this->auth->login(
            $request,
            $request->json(),
            ['doctor', 'admin', 'super_admin']
        );
    }

    public function refresh(Request $request): array
    {
        return $this->auth->refresh($request);
    }

    public function logout(Request $request): array
    {
        return $this->auth->logout($request);
    }

    public function forgotPassword(Request $request): array
    {
        return $this->auth->forgotPassword($request, $request->json());
    }

    public function resetPassword(Request $request): array
    {
        return $this->auth->resetPassword($request, $request->json());
    }

    public function changePassword(Request $request): array
    {
        return $this->auth->changePassword($request, $request->json());
    }

    /**
     * POST /auth/admin/change-password — admin/super_admin changes another user's password.
     * Port of change-password Edge Function admin path.
     */
    public function adminChangePassword(Request $request): array
    {
        $body = $request->json();
        $targetUserId = (string) ($body['target_user_id'] ?? '');
        $newPassword = (string) ($body['new_password'] ?? '');
        $callerRole = $request->user['role'];

        if (strlen($newPassword) < 8) {
            throw new ApiException(422, 'Password must be at least 8 characters');
        }

        $db = Database::instance();
        $targetProfile = $db->row('SELECT id, full_name, email, role FROM profiles WHERE id = ?', [$targetUserId]);
        if ($targetProfile === null) {
            throw new ApiException(404, 'Target user not found');
        }

        $targetRole = $targetProfile['role'];
        $isSuperAdmin = $callerRole === 'super_admin';
        $adminAllowed = ['student', 'doctor'];
        $superAllowed = ['student', 'doctor', 'admin', 'super_admin'];
        $allowed = $isSuperAdmin ? $superAllowed : $adminAllowed;

        if (!in_array($targetRole, $allowed, true)) {
            throw new ApiException(403, $isSuperAdmin
                ? 'Target user role not supported.'
                : 'Only Super Admin can change passwords for Admin or Super Admin accounts.');
        }

        // Update password
        $db->query(
            'UPDATE users SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
            [Password::hash($newPassword), $targetUserId]
        );

        // Touch device rows (same as Edge Function)
        $db->query(
            "UPDATE devices SET last_active_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND status <> 'blocked'",
            [$targetUserId]
        );

        (new AuthService())->bumpSecurityVersion($targetUserId, $request->user['id']);

        AuditService::write($request->user['id'], 'password_changed_by_admin', [
            'target_user_id' => $targetUserId,
            'target_name' => $targetProfile['full_name'],
            'changed_by_role' => $callerRole,
        ]);

        return ['success' => true, 'target_name' => $targetProfile['full_name']];
    }

    public function lookup(Request $request): array
    {
        // Public by necessity (pre-login), so bounded per IP: this endpoint
        // answers "does this identifier exist and who is it", which is a bulk
        // enumeration oracle without a ceiling.
        RateLimitService::perIp(
            $request,
            'identifier_lookup',
            RateLimitService::identifierLookupPerIpPerMinute(),
            60
        );
        $identifier = (string) ($request->json()['identifier'] ?? $request->query('identifier', ''));
        return $this->auth->lookupIdentifier($identifier);
    }

    public function preLoginCheck(Request $request): array
    {
        // Same rationale as lookup(): required before authentication, reveals
        // account existence + device-block state, therefore rate limited.
        RateLimitService::perIp(
            $request,
            'identifier_lookup',
            RateLimitService::identifierLookupPerIpPerMinute(),
            60
        );
        // Accept both the REST-style keys and the original RPC argument names
        // (p_email / p_installation_id) that the mobile app still sends.
        $json = $request->json();
        $identifier = (string) ($json['identifier'] ?? $json['p_email'] ?? $json['email'] ?? '');
        $installationId = isset($json['installation_id']) ? (string) $json['installation_id'] : (isset($json['p_installation_id']) ? (string) $json['p_installation_id'] : null);
        $account = $this->auth->resolveIdentifier($identifier);
        if ($account === null) {
            return ['allowed' => false, 'reason' => 'No account found for this email or phone number.'];
        }
        $result = $this->auth->preLoginDeviceCheck($account['id'], $installationId);
        return array_merge(['allowed' => $result['allowed'] ?? false], $result);
    }

    public function me(Request $request): array
    {
        return ['user' => $this->auth->publicUser($request->user['id'])];
    }

    public function revokeDevice(Request $request): array
    {
        $deviceId = (string) ($request->json()['device_id'] ?? '');
        $reason = (string) ($request->json()['reason'] ?? 'user_request');
        return $this->auth->revokeDevice($request->user['id'], $deviceId, $reason, $request->user['id']);
    }

    public function devices(Request $request): array
    {
        return [
            'devices' => Database::instance()->select(
                'SELECT id, device_name, platform, device_model, os_version, app_version, status, trust_level,
                        last_active_at, registered_at, first_login_at, installation_id
                   FROM devices WHERE user_id = ? ORDER BY last_active_at DESC',
                [$request->user['id']]
            ),
        ];
    }

    /**
     * POST /auth/trash-user — soft-delete user (trash-user Edge Function).
     */
    public function trashUser(Request $request): array
    {
        $body = $request->json();
        $targetUserId = (string) ($body['target_user_id'] ?? $request->params['id'] ?? '');
        $reason = (string) ($body['reason'] ?? 'Trashed by administrator');
        $actorId = $request->user['id'];

        if ($targetUserId === '') {
            throw new ApiException(422, 'target_user_id is required');
        }

        $db = Database::instance();
        $profile = $db->row('SELECT id, role, status FROM profiles WHERE id = ?', [$targetUserId]);
        if ($profile === null) {
            throw new ApiException(404, 'User not found');
        }

        if ($profile['status'] === 'trashed') {
            throw new ApiException(409, 'User is already trashed');
        }
        // Same privilege boundary as AdminController: an Admin may not trash
        // another Admin/Super Admin account. Only a Super Admin may.
        if ($request->user['role'] !== 'super_admin'
            && in_array((string) $profile['role'], ['admin', 'super_admin'], true)) {
            throw new ApiException(403, 'Only a Super Admin can trash an administrator account');
        }

        $retentionDays = (int) $db->value('SELECT retention_days FROM trash_config LIMIT 1', [], 30);
        $previousStatus = $profile['status'];

        // Store previous status in pre_trash_status if column exists,
        // otherwise store it only in the audit log for restore reference.
        $db->query(
            "UPDATE profiles SET
                status = 'trashed',
                trashed_at = UTC_TIMESTAMP(6),
                trash_expires_at = DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? DAY),
                trashed_by = ?,
                trash_reason = ?,
                updated_at = UTC_TIMESTAMP(6)
              WHERE id = ?",
            [$retentionDays, $actorId, $reason, $targetUserId]
        );
        // Best-effort: write pre_trash_status if column exists (non-fatal if missing)
        try {
            $db->query('UPDATE profiles SET pre_trash_status = ? WHERE id = ?',
                [$previousStatus, $targetUserId]);
        } catch (\Throwable $e) {
            // Column does not exist — previous status preserved in audit log
        }

        // Tombstone the email in the users table to free it for reuse.
        // The original email is preserved in profiles.email for restore reference.
        $tombstone = 'trashed-' . substr($targetUserId, 0, 8) . '@deleted.medacademy';
        $db->query('UPDATE users SET email = ? WHERE id = ?', [$tombstone, $targetUserId]);

        // Bump security version to invalidate sessions
        (new AuthService())->bumpSecurityVersion($targetUserId, $actorId);

        AuditService::write($actorId, 'user_trashed', [
            'target_user_id' => $targetUserId,
            'target_role' => $profile['role'],
            'previous_status' => $previousStatus,
            'reason' => $reason,
        ]);

        return ['success' => true, 'status' => 'trashed'];
    }

    /**
     * POST /auth/impersonate — super_admin generates impersonation token.
     */
    public function impersonate(Request $request): array
    {
        // Feature kill switch (Super Admin only capability, so no SA exemption:
        // the flag exists precisely to disable this action). It can never lock
        // anyone out — the console and account recovery do not depend on it.
        (new FeatureFlagService())->assertEnabled('impersonation', $request);

        $body = $request->json();
        $targetUserId = (string) ($body['target_user_id'] ?? '');
        $actorId = $request->user['id'];
        $actorRole = $request->user['role'];

        if ($actorRole !== 'super_admin') {
            throw new ApiException(403, 'Only Super Admin can impersonate');
        }

        if ($targetUserId === '') {
            throw new ApiException(422, 'target_user_id is required');
        }

        $db = Database::instance();
        $target = $db->row('SELECT id, email, role, full_name, status, security_version FROM profiles WHERE id = ?', [$targetUserId]);
        if ($target === null) {
            AuditService::write($actorId, 'impersonation_failed', [
                'target_user_id' => $targetUserId,
                'reason' => 'target_not_found',
            ]);
            throw new ApiException(404, 'User not found');
        }

        if ($target['role'] === 'super_admin') {
            AuditService::write($actorId, 'impersonation_failed', [
                'target_user_id' => $targetUserId,
                'reason' => 'target_is_super_admin',
            ]);
            throw new ApiException(403, 'Cannot impersonate Super Admin accounts');
        }
        if ($actorId === $targetUserId) {
            throw new ApiException(400, 'Cannot impersonate yourself');
        }

        // A suspended/blocked target must not gain a fresh session through
        // impersonation — the account-status policy is preserved.
        if (in_array((string) $target['status'], ['suspended', 'blocked', 'trashed', 'deleted'], true)) {
            AuditService::write($actorId, 'impersonation_failed', [
                'target_user_id' => $targetUserId,
                'reason' => 'target_status_' . (string) $target['status'],
            ]);
            throw new ApiException(403, 'Cannot impersonate a ' . (string) $target['status'] . ' account');
        }

        // Generate a temporary session for the TARGET user. The 4th argument
        // (deviceId) is contract-valid as null: the impersonated session is not
        // bound to the ACTOR's device (revoking the actor's device must not kill
        // the target session), and register() uses the same null shape when no
        // device is registered. security_version is the TARGET's current value —
        // AuthMiddleware rejects tokens whose sv is lower than the profile's.
        $session = (new \MedAcademy\Auth\SessionManager())->issue(
            $targetUserId,
            $target['role'],
            (int) $target['security_version'],
            null
        );

        AuditService::write($actorId, 'impersonation_started', [
            'target_user_id' => $targetUserId,
            'target_name' => $target['full_name'],
            'target_email' => $target['email'],
            'target_role' => $target['role'],
        ]);
        // Alert: a Super Admin session is now acting as another user. Goes to the security
        // event feed (the Security Dashboard), in addition to the audit entry above.
        try {
            (new \MedAcademy\Services\SecurityService())->logEvent((string) $actorId, [
                'event_type'       => 'impersonation_started',
                'detection_method' => 'Super Admin started impersonating a ' . (string) $target['role'] . ' account',
                'policy_action'    => 'log_only',
                'risk_score'       => 30,
                'ip_address'       => $request->clientIp(),
            ]);
        } catch (\Throwable) {
            // Alerting must never block the audited action.
        }

        return [
            'session' => $session,
            'target' => $target,
        ];
    }

    /**
     * POST /auth/impersonation/end — explicit, server-audited end of an
     * impersonation session. MUST be called with the TARGET's (now-current)
     * access token — the impersonated context is the authenticated caller.
     * The client then restores its own stored original session tokens (which
     * the target user can never read), so no secret material crosses the wire.
     */
    public function endImpersonation(Request $request): array
    {
        $userId = (string) $request->user['id']; // the TARGET while impersonating
        $db = Database::instance();

        // Latest impersonation_started whose TARGET is the current caller.
        // (impersonation_started is written with the ORIGINAL Super Admin as
        // actor and the target recorded in details — matching on the target id
        // is what makes this correct from the impersonated side.)
        $start = $db->row(
            "SELECT id FROM audit_logs
              WHERE action = 'impersonation_started'
                AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.target_user_id')) = ?
              ORDER BY created_at DESC LIMIT 1",
            [$userId]
        );

        $alreadyEnded = false;
        if ($start !== null) {
            $endedCount = (int) $db->value(
                "SELECT COUNT(*) FROM audit_logs
                  WHERE action = 'impersonation_ended'
                    AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.start_log_id')) = ?",
                [(string) $start['id']], 0
            );
            $alreadyEnded = $endedCount > 0;
        }

        if ($start === null || $alreadyEnded) {
            // Nothing to end — not a hard error (the client is restoring its
            // session regardless), but the attempt is audited so a repeated
            // end-call or a forged one is visible.
            AuditService::write($userId, 'impersonation_failed', [
                'reason' => 'end_without_active_session',
            ]);
            return ['success' => false, 'message' => 'No active impersonation session.'];
        }

        AuditService::write($userId, 'impersonation_ended', [
            'target_user_id' => $userId,
            'start_log_id' => (string) $start['id'],
        ]);

        return ['success' => true];
    }
}
