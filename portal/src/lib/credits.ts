export interface LedgerRow {
  id: string;
  created_at: string;
  transaction_type: string;
  amount: number;
  balance_before: number | null;
  balance_after: number | null;
  notes: string | null;
  reason: string | null;
  doctor_id: string | null;
  doctor_name: string | null;
  doctor_email: string | null;
  performed_by_name: string | null;
  performed_by_role: string | null;
  student_name: string | null;
  course_title: string | null;
}

export interface DoctorSummary {
  id: string;
  full_name: string;
  email: string;
  total_received: number;
  total_used: number;
  current_balance: number;
  total_removed: number | string;
  total_refunded: number | string;
}

/** Types that add to a doctor's balance, mirrored from the app. */
export const ADD_TYPES = ['allocation', 'grant_admin', 'grant_super_admin', 'adjustment', 'transfer', 'restoration', 'redeem'];
export const USE_TYPES = ['consumption'];
export const REMOVE_TYPES = ['deduction', 'expiry', 'refund', 'revoke'];

export const LEDGER_TYPES = [
  'allocation', 'grant_admin', 'grant_super_admin', 'redeem', 'adjustment', 'transfer', 'restoration',
  'consumption', 'deduction', 'expiry', 'refund', 'revoke',
];

export function kindOf(type: string): 'add' | 'use' | 'remove' {
  if (USE_TYPES.includes(type)) return 'use';
  if (REMOVE_TYPES.includes(type)) return 'remove';
  return 'add';
}
