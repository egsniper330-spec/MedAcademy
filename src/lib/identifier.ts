// src/lib/identifier.ts
// Shared utilities for identifier detection and phone normalization.
// Used by sign-in, registration, user-search, credits, and admin screens.

import { backendClient } from '@/client/backendClient';
import { isMaintenanceError } from '@/lib/maintenanceStateModel';

export type IdentifierType = 'email' | 'phone' | 'user_id' | 'name';

/**
 * Detect what kind of identifier the user typed.
 * Used to switch keyboard type and icon on sign-in.
 */
export function detectIdentifierType(value: string): IdentifierType {
  const v = value.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return 'user_id';
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return 'email';
  // 4+ chars: covers short test numbers (e.g. "11223") as well as full E.164 / local formats
  if (/^[\+0-9\s\-\.\(\)]{4,}$/.test(v)) return 'phone';
  return 'name';
}

/**
 * Normalize a phone number to E.164 format on the client side.
 * Mirrors the DB normalize_phone_e164() function.
 * Default country: Egypt (+20) for ambiguous local numbers.
 *
 * Accepted formats → normalized result:
 *   +201020182886   → +201020182886  (already E.164)
 *   00201020182886  → +201020182886  (00-prefix)
 *   201020182886    → +201020182886  (country code without +)
 *   01020182886     → +201020182886  (local with leading 0)
 *   1020182886      → +201020182886  (national bare 10-digit)
 */
export function normalizePhoneE164(phone: string): string | null {
  const cleaned = phone.replace(/[\s\-\.\(\)]/g, '');
  if (!cleaned) return null;

  // Already E.164
  if (/^\+[1-9][0-9]{6,14}$/.test(cleaned)) return cleaned;

  // 00XX prefix → +XX  (e.g. 00201020182886 → +201020182886)
  if (/^00[1-9][0-9]{6,14}$/.test(cleaned)) return '+' + cleaned.slice(2);

  // Country code without + — e.g. 201020182886 (12 digits: EG code 20 + 10-digit national)
  if (/^20[1-9][0-9]{8,9}$/.test(cleaned)) return '+' + cleaned;

  // Egyptian mobile 01x with leading zero — e.g. 01020182886
  if (/^0[1-9][0-9]{8,9}$/.test(cleaned)) return '+20' + cleaned.slice(1);

  // Bare 10-digit Egyptian national number — e.g. 1020182886
  if (/^1[0-9]{9}$/.test(cleaned)) return '+20' + cleaned;

  return null;
}

/**
 * Format an E.164 number for display in the national format of its country.
 * Delegates to phone.ts which uses the full COUNTRIES catalogue, supporting
 * every country in the system without hardcoding.
 *
 * +201020182886  →  01020182886  (Egypt)
 * +12125551234   →  2125551234   (US — no leading 0)
 */
export { displayPhoneNational } from '@/lib/phone';

/**
 * Detect lookup method label for audit logs.
 */
export function getLookupMethod(identifier: string): string {
  return detectIdentifierType(identifier.trim());
}

/**
 * Given an email, phone, or user_id: return the email address to use for
 * PHP authentication. For phone-based lookup we call the
 * `get_email_by_phone` endpoint, which is intentionally callable before
 * authentication and returns only the matching email. Querying profiles
 * directly before login would be unauthorized.
 */
export async function resolveEmailFromIdentifier(identifier: string): Promise<string | null> {
  // SECURITY (S4): the app no longer asks the server to turn a phone number or user id into
  // an e-mail address before sign-in (that public lookup leaked addresses). The identifier is
  // sent as typed and the server resolves the account during sign-in and the pre-login device
  // check, with the same generic answers for unknown accounts. The name kept for call sites.
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  const type = detectIdentifierType(trimmed);
  if (type === 'email') return trimmed.toLowerCase();
  if (type === 'phone') return normalizePhoneE164(trimmed) ?? trimmed;
  return trimmed;
}
