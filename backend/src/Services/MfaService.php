<?php

declare(strict_types=1);

namespace MedAcademy\Services;

use MedAcademy\Database\Database;
use MedAcademy\Http\ApiException;
use MedAcademy\Utils\Config;
use MedAcademy\Utils\Uuid;

/**
 * TOTP (RFC 6238, SHA-1, 6 digits, 30 s) two-step verification for admin and super admin.
 *
 * - The secret is stored encrypted (AES-256-GCM); recovery codes are stored hashed.
 * - A code is accepted once: the last accepted time step is stored and never reused.
 * - Enrollment: start() creates a pending secret, confirm() checks one code, flips the account
 *   to enrolled and returns 10 recovery codes (shown once).
 * - Enforcement is a server switch (MFA_ENFORCE=1). While it is off, only accounts that
 *   enrolled are asked for a code; nobody else is affected.
 */
final class MfaService
{
    public const ROLES = ['admin', 'super_admin'];
    private const STEP = 30;
    private const DIGITS = 6;
    private const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function enforced(): bool
    {
        return Config::bool('MFA_ENFORCE', false);
    }

    public static function appliesTo(string $role): bool
    {
        return in_array($role, self::ROLES, true);
    }

    /** @return array{enrolled:bool,pending:bool,recovery_remaining:int,enforced:bool} */
    public function status(string $userId): array
    {
        $db = Database::instance();
        $row = $db->row('SELECT enrolled_at FROM user_mfa WHERE user_id = ?', [$userId]);
        $remaining = (int) $db->value('SELECT COUNT(*) FROM user_mfa_recovery WHERE user_id = ? AND used_at IS NULL', [$userId], 0);
        return [
            'enrolled' => $row !== null && $row['enrolled_at'] !== null,
            'pending' => $row !== null && $row['enrolled_at'] === null,
            'recovery_remaining' => $remaining,
            'enforced' => self::enforced(),
        ];
    }

    public function isEnrolled(string $userId): bool
    {
        return (bool) $this->status($userId)['enrolled'];
    }

    /** Create (or replace a pending) secret. Refuses when already enrolled. */
    public function start(string $userId, string $label): array
    {
        $db = Database::instance();
        if ($this->isEnrolled($userId)) {
            throw new ApiException(409, 'Two-step verification is already set up for this account.', 'mfa_already_enrolled');
        }
        $secret = $this->base32(random_bytes(20));
        $enc = $this->encrypt($secret);
        $db->query('DELETE FROM user_mfa WHERE user_id = ? AND enrolled_at IS NULL', [$userId]);
        $db->query('INSERT INTO user_mfa (user_id, secret_enc) VALUES (?, ?)', [$userId, $enc]);
        $issuer = 'MedAcademy';
        $uri = 'otpauth://totp/' . rawurlencode($issuer . ':' . $label)
            . '?secret=' . $secret . '&issuer=' . rawurlencode($issuer) . '&algorithm=SHA1&digits=6&period=30';
        return ['secret' => $secret, 'otpauth_uri' => $uri];
    }

    /** Confirm the pending secret with one valid code. Returns the 10 recovery codes once. */
    public function confirm(string $userId, string $code): array
    {
        $db = Database::instance();
        $row = $db->row('SELECT secret_enc, enrolled_at FROM user_mfa WHERE user_id = ?', [$userId]);
        if ($row === null || $row['enrolled_at'] !== null) {
            throw new ApiException(409, 'Start the setup first.', 'mfa_not_pending');
        }
        $counter = $this->matchCounter($this->decrypt((string) $row['secret_enc']), $code, 0);
        if ($counter === null) {
            throw new ApiException(422, 'That code is not correct. Check the time on your phone and try the next code.', 'mfa_invalid');
        }
        $db->query('UPDATE user_mfa SET enrolled_at = UTC_TIMESTAMP(6), last_counter = 0, updated_at = UTC_TIMESTAMP(6) WHERE user_id = ?', [$userId]);
        return $this->newRecoveryCodes($userId);
    }

    /**
     * Verify a sign-in code: a 6-digit TOTP or an unused recovery code.
     * Returns 'totp' | 'recovery' on success, null when wrong.
     */
    public function verifyLogin(string $userId, string $code): ?string
    {
        $code = trim($code);
        $db = Database::instance();
        $row = $db->row('SELECT secret_enc, last_counter FROM user_mfa WHERE user_id = ? AND enrolled_at IS NOT NULL', [$userId]);
        if ($row === null) {
            return null;
        }
        if (preg_match('/^\d{6}$/', preg_replace('/\s+/', '', $code) ?? '')) {
            $counter = $this->matchCounter($this->decrypt((string) $row['secret_enc']), $code, (int) $row['last_counter']);
            if ($counter === null) {
                return null;
            }
            // Atomic: only the request that moves the counter forward wins (replay protection).
            $n = $db->query('UPDATE user_mfa SET last_counter = ? WHERE user_id = ? AND last_counter < ?', [$counter, $userId, $counter])->rowCount();
            return $n === 1 ? 'totp' : null;
        }
        $hash = $this->recoveryHash($code);
        $n = $db->query(
            'UPDATE user_mfa_recovery SET used_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND code_hash = ? AND used_at IS NULL LIMIT 1',
            [$userId, $hash]
        )->rowCount();
        return $n === 1 ? 'recovery' : null;
    }

    /** Remove an account's 2FA (admin recovery script / super admin reset). */
    public function reset(string $userId): void
    {
        $db = Database::instance();
        $db->query('DELETE FROM user_mfa WHERE user_id = ?', [$userId]);
        $db->query('DELETE FROM user_mfa_recovery WHERE user_id = ?', [$userId]);
    }

    /** @return string[] */
    private function newRecoveryCodes(string $userId): array
    {
        $db = Database::instance();
        $db->query('DELETE FROM user_mfa_recovery WHERE user_id = ?', [$userId]);
        $codes = [];
        for ($i = 0; $i < 10; $i++) {
            $raw = strtolower(bin2hex(random_bytes(5)));
            $code = substr($raw, 0, 5) . '-' . substr($raw, 5, 5);
            $codes[] = $code;
            $db->query(
                'INSERT INTO user_mfa_recovery (id, user_id, code_hash) VALUES (?, ?, ?)',
                [Uuid::v4(), $userId, $this->recoveryHash($code)]
            );
        }
        return $codes;
    }

    public function regenerateRecovery(string $userId): array
    {
        if (!$this->isEnrolled($userId)) {
            throw new ApiException(409, 'Two-step verification is not set up.', 'mfa_not_enrolled');
        }
        return $this->newRecoveryCodes($userId);
    }

    private function recoveryHash(string $code): string
    {
        return hash_hmac('sha256', strtolower(str_replace([' ', '-'], '', $code)), $this->key());
    }

    /** Returns the matching time step (> $after) within +-1 step, or null. */
    private function matchCounter(string $secret, string $code, int $after): ?int
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if (!preg_match('/^\d{6}$/', $code)) {
            return null;
        }
        $key = $this->unbase32($secret);
        $now = intdiv(time(), self::STEP);
        for ($c = $now - 1; $c <= $now + 1; $c++) {
            if ($c > $after && hash_equals($this->hotp($key, $c), $code)) {
                return $c;
            }
        }
        return null;
    }

    private function hotp(string $key, int $counter): string
    {
        $bin = hash_hmac('sha1', pack('J', $counter), $key, true);
        $o = ord($bin[19]) & 0x0f;
        $n = ((ord($bin[$o]) & 0x7f) << 24) | (ord($bin[$o + 1]) << 16) | (ord($bin[$o + 2]) << 8) | ord($bin[$o + 3]);
        return str_pad((string) ($n % (10 ** self::DIGITS)), self::DIGITS, '0', STR_PAD_LEFT);
    }

    private function base32(string $bin): string
    {
        $bits = '';
        foreach (str_split($bin) as $ch) {
            $bits .= str_pad(decbin(ord($ch)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bits, 5) as $chunk) {
            $out .= self::B32[bindec(str_pad($chunk, 5, '0'))];
        }
        return $out;
    }

    private function unbase32(string $s): string
    {
        $bits = '';
        foreach (str_split(strtoupper($s)) as $ch) {
            $p = strpos(self::B32, $ch);
            if ($p !== false) {
                $bits .= str_pad(decbin($p), 5, '0', STR_PAD_LEFT);
            }
        }
        $out = '';
        foreach (str_split($bits, 8) as $byte) {
            if (strlen($byte) === 8) {
                $out .= chr(bindec($byte));
            }
        }
        return $out;
    }

    private function key(): string
    {
        $secret = Config::string('MFA_KEY', Config::string('JWT_SECRET'));
        if (strlen($secret) < 16) {
            throw new ApiException(500, 'Two-step verification is not available on this server.', 'mfa_unavailable');
        }
        return hash_hmac('sha256', 'medacademy-mfa-v1', $secret, true);
    }

    private function encrypt(string $plain): string
    {
        $iv = random_bytes(12);
        $tag = '';
        $ct = openssl_encrypt($plain, 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, $iv, $tag);
        if ($ct === false) {
            throw new ApiException(500, 'Two-step verification is not available on this server.', 'mfa_unavailable');
        }
        return base64_encode($iv . $tag . $ct);
    }

    private function decrypt(string $blob): string
    {
        $raw = base64_decode($blob, true) ?: '';
        $plain = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $this->key(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
        if ($plain === false) {
            throw new ApiException(500, 'Two-step verification is not available on this server.', 'mfa_unavailable');
        }
        return $plain;
    }
}
