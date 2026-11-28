<?php

declare(strict_types=1);

namespace MedAcademy\Services;

use MedAcademy\Auth\Password;
use MedAcademy\Auth\SessionManager;
use MedAcademy\Database\Database;
use MedAcademy\Http\ApiException;
use MedAcademy\Http\Request;
use MedAcademy\Notifications\EmailService;
use MedAcademy\Utils\Config;
use MedAcademy\Utils\Uuid;

/**
 * AuthService — the PHP equivalent of the Supabase Auth (GoTrue) flows plus
 * the pre-login / device-binding RPCs the app depends on:
 *
 *   pre_login_device_check (00156)  -> self::preLoginDeviceCheck()
 *   register_device_for_user (00172)-> self::registerDevice()
 *   get_email_by_phone / lookup_user_by_identifier -> self::resolveIdentifier()
 *
 * Business rules preserved: blocked-device-first check, max_devices limits,
 * allow_multiple/allow_unlimited overrides, revoked-row resurrection,
 * account status enforcement, security_version session revocation.
 */
final class AuthService
{
    private SessionManager $sessions;

    public function __construct(
        ?SessionManager $sessions = null,
        private readonly FeatureFlagService $flags = new FeatureFlagService()
    ) {
        $this->sessions = $sessions ?? new SessionManager();
    }

    // -----------------------------------------------------------------------
    // Registration
    // -----------------------------------------------------------------------
    public function register(Request $request, array $data): array
    {
        $this->rateLimit('register:' . $request->clientIp(), Config::int('RATE_LIMIT_REGISTER_PER_HOUR', 10), 3600);

        // Feature flag: user_registration — refused BEFORE any row is created
        // (403 feature_disabled). Availability policy only: it never relaxes
        // authentication, account-status or security checks.
        $this->flags->assertEnabled('user_registration', $request);

        $email = strtolower(trim((string) ($data['email'] ?? '')));
        $phone = trim((string) ($data['phone'] ?? ''));
        $password = (string) ($data['password'] ?? '');
        $fullName = trim((string) ($data['full_name'] ?? ''));
        $role = (string) ($data['role'] ?? 'student');
        $meta = is_array($data['metadata'] ?? null) ? $data['metadata'] : [];

        if ($email === '' && $phone === '') {
            throw new ApiException(422, 'An email or phone number is required');
        }
        if (strlen($password) < 8) {
            throw new ApiException(422, 'Password must be at least 8 characters');
        }
        if (!in_array($role, ['student', 'doctor'], true)) {
            throw new ApiException(422, 'Invalid role for self-registration');
        }

        $db = Database::instance();

        // identifier uniqueness (mirrors users_email_key / users_phone_key)
        if ($email !== '') {
            $exists = $db->value('SELECT COUNT(*) FROM users WHERE LOWER(email) = ?', [$email], 0);
            if ($exists > 0) {
                throw new ApiException(409, 'An account with this email already exists', 'email_taken');
            }
        }
        if ($phone !== '') {
            $phoneE164 = $this->normalizePhone($phone);
            $exists = $db->value('SELECT COUNT(*) FROM users WHERE phone = ?', [$phoneE164], 0);
            if ($exists > 0) {
                throw new ApiException(409, 'An account with this phone number already exists', 'phone_taken');
            }
        }

        $userId = Uuid::v4();
        $autoConfirm = Config::bool('AUTH_AUTO_CONFIRM', true);
        $confirmedAt = $autoConfirm ? 'UTC_TIMESTAMP(6)' : 'NULL';

        try {
            $db->transaction(function (Database $db) use ($userId, $email, $phone, $password, $fullName, $role, $meta, $confirmedAt) {
                // NOTE: `phone` is intentionally NOT part of this INSERT. MySQL
                // forbids a trigger from updating the table used by the invoking
                // statement (Error 1442): inserting users.phone would fire
                // trg_sync_auth_phone_on_new_user → UPDATE profiles → fires
                // trg_sync_auth_phone_on_profile_update → UPDATE users → 1442 → 500.
                // The UPDATE profiles below (same transaction) performs the sync
                // legally: its profile-update trigger writes users.phone back,
                // so the end state (users.phone + profiles.phone_e164) is identical.
                // Allocate the user-facing MED-##### id INSIDE the transaction.
                // The DB trigger validates this value and stores it, so every
                // application path draws from the one allocator
                // (PublicUserIdService: 5-digit ceiling + secure random tail).
                // A rolled-back creation also rolls the sequence draw back.
                $metaWithPublicId = array_merge($meta, [
                    'public_user_id' => PublicUserIdService::allocate(),
                ]);

                $db->insert(
                    'INSERT INTO users
                       (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, phone_confirmed_at, created_at, updated_at)
                     VALUES (?, ?, ?, ?, ' . $confirmedAt . ', ' . $confirmedAt . ', UTC_TIMESTAMP(6), UTC_TIMESTAMP(6))',
                    [
                        $userId,
                        $email !== '' ? $email : null,
                        Password::hash($password),
                        json_encode(array_merge(['full_name' => $fullName, 'role' => $role], $metaWithPublicId), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
                    ]
                );

                // profiles row is created by trg_on_auth_user_created trigger;
                // UPDATE it to fill fields the trigger doesn't set.
                $db->query(
                    'UPDATE profiles
                        SET email = ?, full_name = ?, phone = ?, phone_e164 = ?,
                            role = ?, status = ?, watermark_id = ?,
                            created_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6)
                      WHERE id = ?',
                    [
                        $email !== '' ? $email : '',
                        $fullName,
                        $phone !== '' ? $phone : null,
                        $phone !== '' ? $this->normalizePhone($phone) : null,
                        $role,
                        'active',
                        $this->nextWatermarkId(),
                        $userId,
                    ]
                );
            });
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') {
                throw new ApiException(409, 'An account with this email or phone already exists', 'identifier_taken');
            }
            throw $e;
        }

        AuditService::write($userId, 'register', ['email' => $email, 'phone' => $phone !== ''], $request->clientIp());

        // Auto-login on registration (matches the app's current UX where the
        // account is usable immediately).
        if ($autoConfirm) {
            $device = $this->devicePayload($request, $data);
            $deviceId = null;
            // Device registration is optional during sign-up — the client may
            // not have fingerprint info yet. If it fails, we still return a
            // usable session so the user is not locked out.
            if (!empty($device['fingerprint'])) {
                try {
                    $registered = $this->registerDevice($userId, $device, true);
                    $deviceId = $registered['device_id'] ?? null;
                } catch (\Throwable) {
                    // Device registration failed — session is still valid.
                }
            }
            return [
                'user' => $this->publicUser($userId),
                'session' => $this->sessions->issue($userId, $role, 0, $deviceId),
            ];
        }

        return ['user' => $this->publicUser($userId), 'session' => null, 'requires_email_confirmation' => true];
    }

    // -----------------------------------------------------------------------
    // Login
    // -----------------------------------------------------------------------
    /**
     * @param list<string>|null $allowedRoles When set, the AUTHENTICATED
     *        profile role must be in this list or no session is issued. The
     *        portal passes ['doctor','admin','super_admin']; mobile passes
     *        null so student login is unchanged.
     */
    public function login(Request $request, array $data, ?array $allowedRoles = null): array
    {
        $this->rateLimit('login:' . $request->clientIp(), Config::int('RATE_LIMIT_LOGIN_PER_MINUTE', 10), 60);

        $identifier = trim((string) ($data['identifier'] ?? $data['email'] ?? ''));
        $password = (string) ($data['password'] ?? '');
        if ($identifier === '' || $password === '') {
            throw new ApiException(422, 'Identifier and password are required');
        }

        // Source+identifier cooldown. Checked BEFORE the credentials are read so
        // a known and an unknown identifier are treated identically here, and
        // before Password::verify so a locked pair cannot be used to brute force.
        $pairThrottle = new LoginPairThrottleService();
        $pairThrottle->assertAllowed($request->clientIp(), $identifier);

        $account = $this->resolveIdentifier($identifier);
        if ($account === null) {
            $pairThrottle->recordFailure($request->clientIp(), $identifier);
            $this->recordLogin(null, $request, false, 'no_account');
            throw new ApiException(401, 'Invalid login credentials');
        }
        $userId = $account['id'];
        $hash = $account['encrypted_password'] ?? '';
        if (!Password::verify($password, $hash)) {
            $pairThrottle->recordFailure($request->clientIp(), $identifier);
            $this->recordLogin($userId, $request, false, 'wrong_password');
            throw new ApiException(401, 'Invalid login credentials');
        }
        // Credentials verified: the pair's failure history is cleared.
        $pairThrottle->clear($request->clientIp(), $identifier);

        // transparent re-hash (upgrades Supabase $2a$ hashes to $2y$)
        if (Password::needsRehash($hash)) {
            Database::instance()->query(
                'UPDATE users SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
                [Password::hash($password), $userId]
            );
        }

        // account status checks (mirrors the RLS + login guards)
        if (in_array($account['status'], ['suspended', 'blocked'], true)) {
            $this->recordLogin($userId, $request, false, 'suspended');
            throw new ApiException(403, 'This account has been suspended. Please contact support.', 'account_suspended');
        }
        if (in_array($account['status'], ['trashed', 'deleted'], true)) {
            $this->recordLogin($userId, $request, false, 'deleted');
            throw new ApiException(401, 'Invalid login credentials');
        }

        // ── Portal role gate ────────────────────────────────────────────────
        // Checked from the credential-verified account row, BEFORE any feature
        // flag, device registration or session issue. A student who signs in to
        // the staff portal therefore receives no token at all.
        if ($allowedRoles !== null && !in_array((string) ($account['role'] ?? ''), $allowedRoles, true)) {
            $this->recordLogin($userId, $request, false, 'portal_role_forbidden');
            throw new ApiException(
                403,
                'This portal is for doctors, administrators and super administrators only. Students must use the mobile app.',
                'portal_role_forbidden'
            );
        }

        // ── Feature flag: user_login ────────────────────────────────────────
        // Evaluated AFTER the credentials are verified and AFTER the account
        // status policy above (a suspended/blocked account is refused whatever
        // this flag says) and BEFORE a session is issued. The role comes from
        // the authenticated account row — never a client-supplied value — and
        // Super Admin sign-in is never blocked, so whoever disabled the flag
        // can always sign in and switch it back on.
        if (($account['role'] ?? '') !== 'super_admin') {
            $this->flags->assertEnabled('user_login', $request);
        }

        // ── Two-step verification (admin / super admin) ─────────────────────
        // Asked ONCE per sign-in, after the password is verified and before any session or
        // device row is created. Accounts that enrolled always need a code; accounts that have
        // not enrolled are only stopped when the server switch MFA_ENFORCE is on (they then
        // enroll through /auth/mfa/enroll/* and sign in again). The session that follows is a
        // normal long-lived one: nothing here is asked on app open.
        if (MfaService::appliesTo((string) ($account['role'] ?? ''))) {
            $mfa = new MfaService();
            if ($mfa->isEnrolled($userId)) {
                $code = trim((string) ($data['totp_code'] ?? $data['recovery_code'] ?? ''));
                if ($code === '') {
                    $this->recordLogin($userId, $request, false, 'mfa_required');
                    throw new ApiException(401, 'Enter the 6-digit code from your authenticator app.', 'mfa_required');
                }
                RateLimitService::forKey('mfa_code', $userId, 8, 300);
                if ($mfa->verifyLogin($userId, $code) === null) {
                    $pairThrottle->recordFailure($request->clientIp(), $identifier);
                    $this->recordLogin($userId, $request, false, 'mfa_invalid');
                    throw new ApiException(401, 'That code is not correct or was already used.', 'mfa_invalid');
                }
            } elseif (MfaService::enforced()) {
                $this->recordLogin($userId, $request, false, 'mfa_enrollment_required');
                throw new ApiException(403, 'Two-step verification must be set up before you can sign in.', 'mfa_enrollment_required');
            }
        }

        // device pre-login check (pre_login_device_check port)
        $deviceData = $this->devicePayload($request, $data);
        $installationId = $deviceData['installation_id'] ?? null;
        $preCheck = $this->preLoginDeviceCheck($userId, $installationId);
        if (($preCheck['allowed'] ?? false) !== true) {
            $this->recordLogin($userId, $request, false, 'device_check');
            throw new ApiException(403, (string) ($preCheck['reason'] ?? 'Device not allowed'), 'device_blocked');
        }

        // Register / update the device row ONLY when the client supplied the
        // device payload. The original Supabase flow registers the device AFTER
        // login via the device-binding endpoint (the app computes its fingerprint
        // post-login), so a missing fingerprint here must never hard-fail a valid
        // credential login. Blocked-device enforcement still runs above via
        // preLoginDeviceCheck whenever the client sends installation_id.
        $device = null;
        if (($deviceData['fingerprint'] ?? '') !== '' || ($deviceData['installation_id'] ?? null) !== null) {
            $device = $this->registerDevice($userId, $deviceData, true);
        }
        if (isset($device['error'])) {
            $this->recordLogin($userId, $request, false, 'device_registration');
            throw new ApiException(403, (string) $device['error'], 'device_blocked');
        }

        // A credential-only login (no device payload) leaves $device null — the
        // comment above requires that to be legal. Read the id through `?? null`
        // so the common no-fingerprint case does not raise
        // "Trying to access array offset on null" into the error log on every
        // such request (and would 500 wherever warnings are converted).
        $deviceId = $device['id'] ?? null;

        $this->recordLogin($userId, $request, true);
        AuditService::write($userId, 'login', ['device_id' => $deviceId], $request->clientIp());

        return [
            'user' => $this->publicUser($userId),
            'session' => $this->sessions->issue($userId, $account['role'], (int) $account['security_version'], $deviceId),
            'device' => $device,
        ];
    }

    /**
     * Credential check for the pre-session two-step enrollment endpoints. Same lookup, same
     * throttles and the same generic failure as login(); only admin / super admin qualify.
     *
     * @return array<string,mixed> the account row
     */
    public function accountForMfaEnrollment(Request $request, array $data): array
    {
        $this->rateLimit('login:' . $request->clientIp(), Config::int('RATE_LIMIT_LOGIN_PER_MINUTE', 10), 60);
        $identifier = trim((string) ($data['identifier'] ?? $data['email'] ?? ''));
        $password = (string) ($data['password'] ?? '');
        if ($identifier === '' || $password === '') {
            throw new ApiException(422, 'Identifier and password are required');
        }
        $pairThrottle = new LoginPairThrottleService();
        $pairThrottle->assertAllowed($request->clientIp(), $identifier);
        $account = $this->resolveIdentifier($identifier);
        if ($account === null || !Password::verify($password, (string) ($account['encrypted_password'] ?? ''))
            || in_array($account['status'], ['suspended', 'blocked', 'trashed', 'deleted'], true)
            || !MfaService::appliesTo((string) ($account['role'] ?? ''))) {
            $pairThrottle->recordFailure($request->clientIp(), $identifier);
            throw new ApiException(401, 'Invalid login credentials');
        }
        return $account;
    }

    public function refresh(Request $request): array
    {
        // Refresh-token rotation is an unauthenticated-capable operation whose
        // only secret is a 96-hex-char token — brute force is infeasible, but
        // the endpoint also performs a DB read+write per attempt, so a flood is
        // a cheap DoS and a token-guessing oracle. Generous per-IP ceiling: a
        // carrier NAT shares one address with many subscribers, so this is
        // sized to never touch legitimate refresh traffic.
        RateLimitService::perIp(
            $request,
            'auth_refresh',
            RateLimitService::refreshPerIpPerMinute(),
            60
        );
        $token = (string) ($request->json()['refresh_token'] ?? '');
        if ($token === '') {
            throw new ApiException(422, 'refresh_token is required');
        }
        return ['session' => $this->sessions->rotate($token)];
    }

    public function logout(Request $request): array
    {
        $userId = $request->user['id'] ?? null;
        $token = (string) ($request->json()['refresh_token'] ?? '');
        if ($token !== '') {
            $this->sessions->revokeToken($token, 'logout');
        }
        AuditService::write($userId, 'logout', [], $request->clientIp());
        return ['success' => true];
    }

    // -----------------------------------------------------------------------
    // Password flows
    // -----------------------------------------------------------------------
    public function forgotPassword(Request $request, array $data): array
    {
        $identifier = trim((string) ($data['identifier'] ?? ''));
        // Abuse control runs BEFORE the feature-flag assertion and BEFORE any
        // identifier lookup: the same 429 path answers known and unknown
        // identifiers alike, so throttling can never be used to probe which
        // accounts exist. Two dimensions — per IP (generous, shared-NAT safe)
        // and per submitted identifier (tight, stops targeted mail bombing).
        // The identifier is stored hashed: no raw e-mail/phone at rest.
        RateLimitService::perIp(
            $request,
            'auth_forgot_ip',
            RateLimitService::forgotPasswordPerIpPerHour(),
            3600
        );
        if ($identifier !== '') {
            RateLimitService::forKey(
                'auth_forgot_id',
                'id:' . substr(hash('sha256', strtolower($identifier)), 0, 32),
                RateLimitService::forgotPasswordPerAccountPerHour(),
                3600
            );
        }
        // Feature flag: password_reset — enforced BEFORE any token exists and
        // before any identifier-existence probe. Authenticated password
        // changes (changePassword) are never gated by this flag.
        $this->flags->assertEnabled('password_reset', $request);
        $account = $this->resolveIdentifier($identifier);
        // Always return success (do not leak which identifiers exist).
        if ($account === null) {
            return ['success' => true];
        }

        $token = bin2hex(random_bytes(32));
        $ttl = Config::int('PASSWORD_RESET_TTL_SECONDS', 1800);
        Database::instance()->insert(
            'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, ip_address, created_at)
             VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL ? SECOND), ?, UTC_TIMESTAMP(6))',
            [Uuid::v4(), $account['id'], hash('sha256', $token), $ttl, $request->clientIp()]
        );

        $email = (string) ($account['email'] ?? $account['profile_email'] ?? '');
        if ($email !== '') {
            $resetUrl = Config::string('APP_URL') . '/reset-password?token=' . $token;
            EmailService::send(
                $email,
                'Reset your MedAcademy password',
                '<p>Use this link to reset your password (valid 30 minutes):</p>'
                . '<p><a href="' . htmlspecialchars($resetUrl, ENT_QUOTES) . '">' . htmlspecialchars($resetUrl) . '</a></p>'
            );
        }
        AuditService::write($account['id'], 'password_reset', ['requested' => true], $request->clientIp());
        return ['success' => true];
    }

    public function resetPassword(Request $request, array $data): array
    {
        // Reset tokens are 256-bit, but this endpoint writes a new password
        // and revokes every session for the target account — throttle by IP so
        // a token-guessing or endpoint-flood attempt cannot run unbounded.
        RateLimitService::perIp(
            $request,
            'auth_reset_ip',
            RateLimitService::resetPasswordPerIpPerHour(),
            3600
        );
        $token = (string) ($data['token'] ?? '');
        $password = (string) ($data['password'] ?? '');
        if (strlen($password) < 8) {
            throw new ApiException(422, 'Password must be at least 8 characters');
        }
        $db = Database::instance();
        $row = $db->row(
            'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?',
            [hash('sha256', $token)]
        );
        if ($row === null || $row['used_at'] !== null || strtotime((string) $row['expires_at']) < time()) {
            throw new ApiException(400, 'Invalid or expired reset token');
        }

        $db->transaction(function () use ($db, $row, $password) {
            $db->query(
                'UPDATE users SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
                [Password::hash($password), $row['user_id']]
            );
            $db->query(
                'UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP(6) WHERE id = ?',
                [$row['id']]
            );
        });

        $this->sessions->revokeAllForUser($row['user_id'], 'password_reset');
        AuditService::write($row['user_id'], 'password_reset', ['completed' => true], $request->clientIp());
        return ['success' => true];
    }

    public function changePassword(Request $request, array $data): array
    {
        $userId = $request->user['id'] ?? null;
        if ($userId === null) {
            throw new ApiException(401, 'Authentication required');
        }
        // Account-scoped, not IP-scoped: this only runs for an authenticated
        // caller and the goal is to stop current-password guessing without a
        // shared carrier NAT ever colliding with an unrelated subscriber.
        RateLimitService::perAccount(
            $request,
            'auth_change_password',
            RateLimitService::changePasswordPerAccountPerHour(),
            3600
        );
        $current = (string) ($data['current_password'] ?? '');
        $new = (string) ($data['new_password'] ?? '');
        if (strlen($new) < 8) {
            throw new ApiException(422, 'New password must be at least 8 characters');
        }

        // The original Supabase change-password flow is session-authenticated:
        // the $auth middleware has already validated the access token, so the
        // current password is an EXTRA check, not a requirement. Only verify it
        // when the caller actually supplies it (self-service UI sends only the
        // new password). Admin changes go through /auth/admin/change-password.
        if ($current !== '') {
            $hash = Database::instance()->value(
                'SELECT encrypted_password FROM users WHERE id = ?',
                [$userId],
                ''
            );
            if (!Password::verify($current, (string) $hash)) {
                throw new ApiException(400, 'Current password is incorrect');
            }
        }

        Database::instance()->transaction(function (Database $db) use ($userId, $new) {
            $db->query(
                'UPDATE users SET encrypted_password = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
                [Password::hash($new), $userId]
            );
            $db->query(
                'UPDATE profiles SET force_password_change = 0 WHERE id = ?',
                [$userId]
            );
        });

        $this->sessions->revokeAllForUser($userId, 'password_changed');
        AuditService::write($userId, 'password_reset', ['changed' => true], $request->clientIp());
        return ['success' => true];
    }

    // -----------------------------------------------------------------------
    // Public User ID (MED-0001 … MED-99999) — canonical normalization + lookup
    // -----------------------------------------------------------------------
    /**
     * Normalize a user-supplied Public User ID to its canonical form
     * (MED-0001 … MED-99999), or return null when the input is not an
     * ID-shaped query.
     *
     * Accepts: "MED-0001", "med-0001", "Med-0001", "MED0001", "med0001",
     *          " 0001 ", "1", "0001", "MED-10000", "10000", "med-48271".
     * Rejects: emails, names, phones, and any value outside the five-digit
     * namespace (0, 6+ digits) — an out-of-range number is never widened into
     * an id.
     *
     * The canonical spelling comes from PublicUserIdService, so lookup and
     * allocation can never disagree on padding or on the 4→5 digit transition.
     */
    public static function normalizePublicUserId(string $input): ?string
    {
        $s = strtoupper(trim($input));
        if ($s === '') {
            return null;
        }
        // Strip an optional leading "MED" + optional separator(s)
        $digits = preg_replace('/^(MED)?[-_\s]*/', '', $s);
        if ($digits === null || $digits === '' || !ctype_digit($digits)) {
            return null;
        }
        $value = (int) $digits;
        if ($value < PublicUserIdService::MIN_VALUE || $value > PublicUserIdService::MAX_VALUE) {
            return null;
        }
        return PublicUserIdService::format($value);
    }

    /**
     * Find exactly one user by canonical Public User ID. Returns the profiles
     * row (including the internal UUID id) or null. Never matches partially —
     * the ID is a unique identifier, not a search string.
     */
    public function findByPublicUserId(string $input): ?array
    {
        $canonical = self::normalizePublicUserId($input);
        if ($canonical === null) {
            return null;
        }
        try {
            return Database::instance()->row(
                'SELECT id, email, phone, phone_e164, full_name, role, status, avatar_url, watermark_id, public_user_id
                   FROM profiles WHERE public_user_id = ? LIMIT 1',
                [$canonical]
            );
        } catch (\Throwable $e) {
            // Migration 009 not applied yet (public_user_id column missing).
            // Degrade gracefully — login/lookup must never break on a
            // not-yet-migrated database; ID search simply becomes a no-op.
            return null;
        }
    }

    // -----------------------------------------------------------------------
    // Identifier resolution (get_email_by_phone / lookup_user_by_identifier)
    // -----------------------------------------------------------------------
    /** E.164 normalisation (same rules as the old get_email_by_phone path). */
    public static function normalizePhoneE164(string $phone): ?string
    {
        $raw = preg_replace('/[\s\-()]/', '', $phone);
        if ($raw === null || $raw === '') {
            return null;
        }
        if (preg_match('/^\+[1-9]\d{6,14}$/', $raw)) {
            return $raw;
        }
        if (preg_match('/^00([1-9]\d{6,14})$/', $raw, $m)) {
            return '+' . $m[1];
        }
        if (preg_match('/^0([1-9]\d{9})$/', $raw, $m) || preg_match('/^([1-9]\d{9})$/', $raw, $m)) {
            return '+20' . $m[1];
        }
        return null;
    }

    public function resolveIdentifier(string $identifier): ?array
    {
        $identifier = trim($identifier);
        if ($identifier === '') {
            return null;
        }
        $db = Database::instance();
        $email = strtolower($identifier);

        // Public User ID (MED-####) — resolve via canonical normalization first
        $byPublicId = $this->findByPublicUserId($identifier);
        if ($byPublicId !== null) {
            return $db->row(
                "SELECT u.id, u.email, u.phone, u.encrypted_password,
                        p.role, p.status, p.security_version, p.email AS profile_email
                   FROM users u
                   JOIN profiles p ON p.id = u.id
                  WHERE u.id = ?
                  LIMIT 1",
                [$byPublicId['id']]
            );
        }

        $row = $db->row(
            "SELECT u.id, u.email, u.phone, u.encrypted_password,
                    p.role, p.status, p.security_version, p.email AS profile_email
               FROM users u
               JOIN profiles p ON p.id = u.id
              WHERE LOWER(u.email) = ? OR u.phone = ? OR LOWER(p.email) = ? OR p.phone_e164 = ? OR p.phone = ?
              LIMIT 1",
            [$email, $identifier, $email, $identifier, $identifier]
        );
        if ($row === null && !str_contains($identifier, '@')) {
            // The app no longer resolves phone -> email before sign-in, so accept any
            // phone format here (01012345678, 0020..., +20...) and match the E.164 form.
            $e164 = self::normalizePhoneE164($identifier);
            if ($e164 !== null && $e164 !== $identifier) {
                $row = $db->row(
                    "SELECT u.id, u.email, u.phone, u.encrypted_password,
                            p.role, p.status, p.security_version, p.email AS profile_email
                       FROM users u
                       JOIN profiles p ON p.id = u.id
                      WHERE u.phone = ? OR p.phone_e164 = ? OR p.phone = ?
                      LIMIT 1",
                    [$e164, $e164, $e164]
                );
            }
        }
        return $row;
    }

    /**
     * Public-facing lookup used by the pre-login "is this identifier known"
     * flow. Returns only existence + resolved email (no credentials).
     */
    public function lookupIdentifier(string $identifier): array
    {
        $account = $this->resolveIdentifier($identifier);
        if ($account === null) {
            return ['found' => false];
        }
        // The e-mail is never returned: this endpoint is public, so it would map any
        // phone number or public id to an address. Sign-in resolves the account itself.
        return ['found' => true];
    }

    // -----------------------------------------------------------------------
    // pre_login_device_check — port of 00156 (blocked-device-first!)
    // -----------------------------------------------------------------------
    public function preLoginDeviceCheck(string $userId, ?string $installationId): array
    {
        $db = Database::instance();
        $profile = $db->row(
            'SELECT id, max_devices, role, status FROM profiles WHERE id = ?',
            [$userId]
        );
        if ($profile === null) {
            return ['allowed' => false, 'reason' => 'No account found for this email or phone number.'];
        }
        if (in_array($profile['status'], ['trashed', 'deleted'], true)) {
            return ['allowed' => false, 'deleted' => true, 'reason' => 'No account found for this email or phone number.'];
        }

        // SECURITY: blocked device check FIRST — a blocked device must never
        // be allowed, even if known or under the device limit.
        if ($installationId !== null && $installationId !== '') {
            $blocked = $db->value(
                "SELECT id FROM devices
                  WHERE user_id = ? AND installation_id = ? AND status = 'blocked' LIMIT 1",
                [$userId, $installationId]
            );
            if ($blocked !== null) {
                return [
                    'allowed' => false,
                    'device_blocked' => true,
                    'reason' => 'This device has been blocked by the administrator. Please contact support.',
                ];
            }
        }

        // Unlimited: super_admin OR max_devices IS NULL
        if ($profile['role'] === 'super_admin' || $profile['max_devices'] === null) {
            return ['allowed' => true, 'unlimited' => true];
        }

        // Known non-blocked installation → always allow (same-device re-login)
        if ($installationId !== null && $installationId !== '') {
            $known = $db->value(
                "SELECT id FROM devices
                  WHERE user_id = ? AND installation_id = ? AND status <> 'blocked' LIMIT 1",
                [$userId, $installationId]
            );
            if ($known !== null) {
                return ['allowed' => true, 'known_device' => true];
            }
        }

        $count = (int) $db->value(
            "SELECT COUNT(*) FROM devices
              WHERE user_id = ? AND status NOT IN ('blocked','logged_out') AND trust_level <> 'revoked'",
            [$userId],
            0
        );
        if ($count >= (int) $profile['max_devices']) {
            return [
                'allowed' => false,
                'limit_reached' => true,
                'reason' => 'This account is already active on another authorized device.',
                'current_count' => $count,
                'max_devices' => (int) $profile['max_devices'],
            ];
        }

        return ['allowed' => true];
    }

    // -----------------------------------------------------------------------
    // register_device_for_user — port of 00172 (idempotent upsert)
    // -----------------------------------------------------------------------
    public function registerDevice(string $userId, array $device, bool $touchFirstLogin = true): array
    {
        $fingerprint = (string) ($device['fingerprint'] ?? '');
        $installationId = $device['installation_id'] ?? null;
        if ($fingerprint === '') {
            throw new ApiException(422, 'device fingerprint is required');
        }

        $db = Database::instance();
        $profile = $db->row('SELECT max_devices, role FROM profiles WHERE id = ?', [$userId]);
        if ($profile === null) {
            throw new ApiException(404, 'User profile not found');
        }

        // blocked device (by installation_id, then by fingerprint)
        $blockedId = null;
        if ($installationId !== null && $installationId !== '') {
            $blockedId = $db->value(
                "SELECT id FROM devices WHERE user_id = ? AND installation_id = ? AND status = 'blocked' LIMIT 1",
                [$userId, $installationId]
            );
        }
        if ($blockedId === null) {
            $blockedId = $db->value(
                "SELECT id FROM devices WHERE user_id = ? AND device_fingerprint = ? AND status = 'blocked' LIMIT 1",
                [$userId, $fingerprint]
            );
        }
        if ($blockedId !== null) {
            return [
                'error' => 'This device has been blocked by the administrator. Please contact support.',
                'device_blocked' => true,
                'device_id' => $blockedId,
            ];
        }

        // find existing device (installation_id first, then fingerprint)
        $existing = null;
        $wasRevoked = false;
        if ($installationId !== null && $installationId !== '') {
            $existing = $db->row(
                "SELECT id, trust_level, status FROM devices
                  WHERE user_id = ? AND installation_id = ? AND status <> 'blocked' LIMIT 1",
                [$userId, $installationId]
            );
        }
        if ($existing === null) {
            $existing = $db->row(
                "SELECT id, trust_level, status FROM devices
                  WHERE user_id = ? AND device_fingerprint = ? AND status <> 'blocked' LIMIT 1",
                [$userId, $fingerprint]
            );
        }
        if ($existing !== null) {
            $wasRevoked = in_array($existing['trust_level'], ['revoked'], true)
                || $existing['status'] === 'logged_out';

            $db->query(
                "UPDATE devices SET
                    status = 'active',
                    trust_level = 'trusted',
                    last_active_at = UTC_TIMESTAMP(6),
                    device_fingerprint = ?,
                    app_version = COALESCE(?, app_version),
                    os_version = COALESCE(?, os_version),
                    ip_address = COALESCE(?, ip_address),
                    device_name = COALESCE(NULLIF(?, 'Unknown Device'), device_name),
                    installation_id = COALESCE(?, installation_id),
                    revoked_at = NULL,
                    revoked_reason = NULL
                  WHERE id = ?",
                [
                    $fingerprint,
                    $device['app_version'] ?? null,
                    $device['os_version'] ?? null,
                    $device['ip_address'] ?? null,
                    $device['device_name'] ?? null,
                    $installationId,
                    $existing['id'],
                ]
            );
            return [
                'device_id' => $existing['id'],
                'status' => 'updated',
                'is_new' => false,
                'was_revoked' => $wasRevoked,
            ];
        }

        // device limit (super_admin and NULL max_devices are unlimited)
        if ($profile['role'] !== 'super_admin' && $profile['max_devices'] !== null) {
            $count = (int) $db->value(
                "SELECT COUNT(*) FROM devices
                  WHERE user_id = ? AND status NOT IN ('blocked','logged_out') AND trust_level <> 'revoked'",
                [$userId],
                0
            );
            if ($count >= (int) $profile['max_devices']) {
                return [
                    'error' => 'This account is already active on another authorized device.',
                    'limit_reached' => true,
                    'current_count' => $count,
                    'max_devices' => (int) $profile['max_devices'],
                ];
            }
        }

        $deviceId = Uuid::v4();
        // registered_at / last_active_at / first_login_at come from column
        // defaults (CURRENT_TIMESTAMP) — never pass SQL expressions as values.
        $db->insert(
            'INSERT INTO devices
               (id, user_id, device_fingerprint, installation_id, device_name, platform, ip_address,
                device_model, os, os_version, app_version, manufacturer,
                status, trust_level)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $deviceId,
                $userId,
                $fingerprint,
                $installationId,
                $device['device_name'] ?? 'Unknown Device',
                $device['platform'] ?? 'unknown',
                $device['ip_address'] ?? null,
                $device['device_model'] ?? null,
                $device['os'] ?? null,
                $device['os_version'] ?? null,
                $device['app_version'] ?? null,
                $device['manufacturer'] ?? null,
                'active',
                'trusted',
            ]
        );

        return ['device_id' => $deviceId, 'status' => 'created', 'is_new' => true];
    }

    public function revokeDevice(string $userId, string $deviceId, string $reason, ?string $actorId = null): array
    {
        $db = Database::instance();
        $device = $db->row('SELECT id, user_id FROM devices WHERE id = ?', [$deviceId]);
        if ($device === null) {
            throw new ApiException(404, 'Device not found');
        }
        $isSelf = $device['user_id'] === $userId;
        $isAdmin = $this->isAdmin($actorId ?? $userId);
        if (!$isSelf && !$isAdmin) {
            throw new ApiException(403, 'Not authorized to revoke this device');
        }

        $db->query(
            "UPDATE devices SET status = 'logged_out', trust_level = 'revoked', revoked_at = UTC_TIMESTAMP(6), revoked_reason = ?
              WHERE id = ?",
            [$reason, $deviceId]
        );
        $this->sessions->revokeDeviceSessions($deviceId, 'device_revoked:' . $reason);
        AuditService::write($userId, 'device_force_logout', ['device_id' => $deviceId, 'reason' => $reason]);
        return ['success' => true];
    }

    /**
     * Admin bump: invalidates every session for a user by incrementing
     * profiles.security_version (matches bump_security_version RPC).
     */
    public function bumpSecurityVersion(string $userId, string $actorId): array
    {
        Database::instance()->query(
            'UPDATE profiles SET security_version = security_version + 1, updated_at = UTC_TIMESTAMP(6) WHERE id = ?',
            [$userId]
        );
        $this->sessions->revokeAllForUser($userId, 'security_version_bump');
        AuditService::write($actorId, 'security_event', ['action' => 'bump_security_version', 'user_id' => $userId]);
        return ['success' => true];
    }

    // -----------------------------------------------------------------------
    // Helpers
    // -----------------------------------------------------------------------
    public function publicUser(string $userId): array
    {
        $row = Database::instance()->row(
            'SELECT id, email, phone, phone_e164, full_name, role, status, avatar_url, watermark_id, public_user_id
               FROM profiles WHERE id = ?',
            [$userId]
        );
        if ($row === null) {
            throw new ApiException(404, 'User not found');
        }
        return $row;
    }

    public function devicePayload(Request $request, array $data): array
    {
        return [
            'fingerprint' => trim((string) ($data['device_fingerprint'] ?? '')),
            'installation_id' => isset($data['installation_id']) && $data['installation_id'] !== '' ? (string) $data['installation_id'] : null,
            'device_name' => trim((string) ($data['device_name'] ?? 'Unknown Device')),
            'platform' => (string) ($data['platform'] ?? $request->platform()),
            'device_model' => isset($data['device_model']) ? (string) $data['device_model'] : null,
            'os' => isset($data['os']) ? (string) $data['os'] : null,
            'os_version' => isset($data['os_version']) ? (string) $data['os_version'] : null,
            'app_version' => isset($data['app_version']) ? (string) $data['app_version'] : null,
            'manufacturer' => isset($data['manufacturer']) ? (string) $data['manufacturer'] : null,
            'ip_address' => $request->clientIp(),
        ];
    }

    public function normalizePhone(string $phone): string
    {
        $phone = preg_replace('/[^\d+]/', '', $phone) ?? '';
        return $phone;
    }

    public function nextWatermarkId(): string
    {
        // sequential hex watermark (00173 made watermark_id sequential)
        $db = Database::instance();
        $db->query('UPDATE watermark_seq SET next_val = next_val + 1 WHERE id = 1');
        $n = (int) $db->value('SELECT next_val - 1 FROM watermark_seq WHERE id = 1', [], 0);
        return strtoupper(dechex($n));
    }

    private function isAdmin(string $userId): bool
    {
        $role = Database::instance()->value('SELECT role FROM profiles WHERE id = ?', [$userId]);
        return in_array($role, ['admin', 'super_admin'], true);
    }

    private function recordLogin(?string $userId, Request $request, bool $success, ?string $failureReason = null): void
    {
        // login_history.user_id is NOT NULL with an FK to profiles. A failed
        // login for an unknown identifier has no user row to reference, so we
        // cannot write the audit row without violating the constraint (which
        // turned a 401 into a 500). Mirrors Supabase, where failed logins for
        // unknown identifiers were not written by the auth service. The
        // attempt is still rate-limited + recorded in the rate_limits table.
        if ($userId === null) {
            return;
        }
        $device = $this->devicePayload($request, $request->json());
        Database::instance()->insert(
            'INSERT INTO login_history (id, user_id, device_fingerprint, device_name, platform, ip_address, success, failure_reason, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(6))',
            [
                Uuid::v4(),
                $userId,
                $device['fingerprint'],
                $device['device_name'],
                $device['platform'],
                $request->clientIp(),
                $success ? 1 : 0,
                $failureReason,
            ]
        );
    }

    private function rateLimit(string $identifier, int $max, int $windowSeconds): void
    {
        // Thin shim: the counter logic now lives in RateLimitService so every
        // abuse-prone endpoint shares one implementation and one storage table.
        // Identifier format ('login:<ip>', 'register:<ip>') and operation
        // ('auth') are unchanged, so a deploy does not reset live counters.
        RateLimitService::legacy($identifier, $max, $windowSeconds);
    }
}
