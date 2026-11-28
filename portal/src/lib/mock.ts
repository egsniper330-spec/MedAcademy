/**
 * Offline demo data for design review. Active only when VITE_MOCK=1 at build/dev time.
 * Never used in production builds unless that flag is set explicitly.
 */
import type { PublicUser } from './api';

const ROLE_KEY = 'med_portal_mock_role';

const NAMES: Record<string, string> = {
  doctor: 'Layla Hassan',
  admin: 'Omar Farouk',
  super_admin: 'Mariam Samir',
};

function roleFromIdentifier(identifier: string): PublicUser['role'] {
  const v = identifier.toLowerCase();
  if (v.includes('super')) return 'super_admin';
  if (v.includes('admin')) return 'admin';
  return 'doctor';
}

function currentUser(): PublicUser {
  const role = ((): PublicUser['role'] => {
    try {
      return (sessionStorage.getItem(ROLE_KEY) as PublicUser['role']) || 'doctor';
    } catch {
      return 'doctor';
    }
  })();
  return { id: `mock-${role}`, email: `${role}@example.com`, full_name: NAMES[role], role, status: 'active' };
}

const day = 86_400_000;
const iso = (n: number) => new Date(Date.now() - n * day).toISOString();

const COURSES = [
  ['Cardiology Essentials', 'published', 1200, 42],
  ['Clinical Pharmacology', 'published', 950, 36],
  ['Anatomy: Thorax and Abdomen', 'published', 800, 58],
  ['Pathology Review', 'draft', 700, 24],
  ['Emergency Medicine Basics', 'published', 1100, 31],
  ['Biochemistry Crash Course', 'archived', 600, 19],
].map(([title, status, price_egp, total_lessons], i) => ({
  id: `c${i + 1}`, title, status, price_egp, total_lessons, created_at: iso(3 + i * 9),
  total_sections: 4 + i, doctor_name: 'Layla Hassan', language: i % 2 ? 'ar' : 'en', difficulty: 'intermediate',
  short_description: 'Core concepts with clinical cases and practice questions.',
}));

const STUDENT_NAMES = ['Ahmed Nabil', 'Sara Mostafa', 'Youssef Adel', 'Nour Hamdy', 'Mona Fathy', 'Karim Said', 'Hana Ibrahim', 'Omar Tarek'];
const USERS = Array.from({ length: 12 }, (_, i) => ({
  id: `u${i}`, email: `user${i}@example.com`, full_name: STUDENT_NAMES[i % 8] + (i > 7 ? ' Jr.' : ''),
  phone: `+2010${1000000 + i * 1371}`, phone_e164: `+2010${1000000 + i * 1371}`,
  role: i === 0 ? 'admin' : i < 4 ? 'doctor' : 'student', status: i === 5 ? 'suspended' : i === 9 ? 'blocked' : 'active',
  created_at: iso(30 + i * 7), updated_at: iso(i),
}));
const DEVICES = Array.from({ length: 8 }, (_, i) => ({
  id: `d${i}`, user_id: `u${i}`, device_name: ['Pixel 8', 'Galaxy S23', 'iPhone 14', 'Redmi Note 12'][i % 4],
  platform: i % 3 === 2 ? 'ios' : 'android', device_model: 'Model X', os_version: '14', app_version: '2.0.1',
  status: i === 6 ? 'blocked' : 'active', trust_level: i % 4 === 0 ? 'high' : 'normal', last_active_at: iso(i * 0.4), registered_at: iso(20 + i),
}));

const ACTIONS = ['course.published', 'user.role_changed', 'video.uploaded', 'device.reset', 'login.succeeded', 'course.published'];
const ACTORS = ['Dr. Layla Hassan', 'Omar Farouk', 'Salma Nabil', 'Youssef Adel', 'Nour El Din', 'Dr. Mariam Samir'];

export function mockSession() {
  return { access_token: 'mock', refresh_token: 'mock-refresh', expires_in: 3600, token_type: 'Bearer' };
}

export function mockRequest(path: string, method: string, body: unknown): unknown {
  if (path === '/portal/auth/login') {
    const identifier = String((body as { identifier?: string })?.identifier ?? '');
    const role = roleFromIdentifier(identifier);
    try { sessionStorage.setItem(ROLE_KEY, role); } catch { /* ignore */ }
    return { user: currentUser(), session: mockSession() };
  }
  if (path === '/auth/refresh') return { session: mockSession() };
  if (path === '/auth/me') return { user: currentUser() };
  if (path === '/auth/logout') return {};
  if (path === '/courses') return { courses: COURSES };
  if (path === '/credits/me') return { allocated: 500, consumed: 363, remaining: 137 };
  if (path === '/doctors/students') {
    return Array.from({ length: 14 }, (_, i) => ({ id: `e${i}`, status: i === 3 ? 'suspended' : 'active', enrolled_at: iso(i * 2), progress_percent: (i * 17) % 100, student: { full_name: STUDENT_NAMES[i % 8] }, course: { id: COURSES[i % 4].id, title: COURSES[i % 4].title } }));
  }
  if (path === '/admin/stats') {
    return { users: 1284, doctors: 46, courses: 83, enrollments: 5412, active_devices: 912, trashed_users: 7 };
  }
  if (path === '/admin/audit-logs') {
    return { logs: ACTIONS.map((action, i) => ({ id: `l${i}`, action, actor_name: ACTORS[i], created_at: iso(i * 0.7) })) };
  }
  if (path === '/notifications') {
    return { notifications: [
      { id: 'n1', title: 'New enrollment', body: 'Sara Mostafa enrolled in Cardiology Essentials.', notification_type: 'enrollment', is_read: false, created_at: iso(0.1) },
      { id: 'n2', title: 'Credits low', body: 'Your credit balance is below 150.', notification_type: 'credits', is_read: false, created_at: iso(1) },
      { id: 'n3', title: 'Video ready', body: 'Lesson 12 finished processing.', notification_type: 'video', is_read: true, created_at: iso(3) },
    ], unread: 2 };
  }
  if (path === '/admin/users') return { users: USERS, total: USERS.length };
  if (path.startsWith('/admin/users/')) return { user: USERS[0], devices: DEVICES.slice(0, 2) };
  if (path === '/api/devices') return DEVICES;
  if (path === '/auth/devices') return { devices: DEVICES.slice(0, 3) };
  if (path === '/device-binding') {
    return { history: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, device_name: DEVICES[i % 3].device_name, platform: DEVICES[i % 3].platform, ip_address: `41.33.12.${20 + i}`, success: i === 4 ? 0 : 1, failure_reason: i === 4 ? 'wrong_password' : null, created_at: iso(i * 0.9) })) };
  }
  if (path === '/credits/transactions') {
    return { transactions: [
      { id: 't1', transaction_type: 'allocation', amount: 200, notes: 'Monthly allocation', balance_before: 0, balance_after: 200, created_at: iso(20) },
      { id: 't2', transaction_type: 'consumption', amount: -12, notes: null, balance_before: 200, balance_after: 188, created_at: iso(9), course_title: 'Cardiology Essentials', student_name: 'Sara Mostafa' },
      { id: 't3', transaction_type: 'consumption', amount: -8, notes: null, balance_before: 188, balance_after: 180, created_at: iso(4), course_title: 'Clinical Pharmacology', student_name: 'Karim Said' },
    ] };
  }
  if (path === '/api/credit_transactions') return [
    { id: 't1', transaction_type: 'allocation', amount: 200, notes: 'Monthly allocation', balance_before: 0, balance_after: 200, created_at: iso(20), doctor_id: 'u1' },
    { id: 't2', transaction_type: 'refund', amount: 20, notes: 'Refund', balance_before: 180, balance_after: 200, created_at: iso(5), doctor_id: 'u2' },
  ];
  if (path === '/analytics/enrollment-stats') {
    return { totals: { enrollments: 5412, unique_students: 3890, courses_with_enrollments: 71, doctors_with_enrollments: 38, courses_total: 83, doctors_total: 46 } };
  }
  if (path === '/analytics/enrollment-stats/courses') {
    return { rows: COURSES.map((c, i) => ({ course_id: c.id, title: c.title, status: c.status, doctor_name: 'Layla Hassan', enrollments: 900 - i * 120, unique_students: 800 - i * 110, last_enrolled_at: iso(i) })) };
  }
  if (path === '/analytics/enrollment-stats/doctors') {
    return { rows: ['Layla Hassan', 'Omar Farouk', 'Mariam Samir', 'Salma Nabil'].map((n, i) => ({ doctor_id: `u${i}`, full_name: n, email: `d${i}@example.com`, status: 'active', courses_count: 9 - i, enrollments: 1200 - i * 250, unique_students: 1000 - i * 200 })) };
  }
  if (path === '/analytics/security-stats') {
    return { total_events: 420, recent_events_24h: 17, root_jailbreak: 21, vpn: 88, proxy: 12, ssl_pinning: 3, screenshot: 140, screen_recording: 52, debug: 9, app_integrity: 4, by_type: [{ event_type: 'vpn', count: 88 }, { event_type: 'screenshot', count: 140 }] };
  }
  if (path === '/api/universities') return [{ id: 'un1', name: 'Cairo University', is_active: 1 }, { id: 'un2', name: 'Alexandria University', is_active: 1 }, { id: 'un3', name: 'Mansoura University', is_active: 0 }];
  if (path === '/api/faculties') return [{ id: 'f1', university_id: 'un1', name: 'Faculty of Medicine', is_active: 1 }, { id: 'f2', university_id: 'un1', name: 'Faculty of Pharmacy', is_active: 1 }];
  if (path === '/api/academic_levels') return [1, 2, 3, 4].map((n) => ({ id: `l${n}`, faculty_id: 'f1', name: `Year ${n}`, display_order: n, is_active: 1 }));
  if (path === '/platform/feature-flags') {
    return { flags: [
      { key: 'offline_downloads', label: 'Offline downloads', description: 'Let students download lessons.', category: 'Content', enabled: true, is_default: true, overrides: 0 },
      { key: 'certificates', label: 'Certificates', description: 'Issue completion certificates.', category: 'Learning', enabled: false, is_default: true, overrides: 2 },
      { key: 'redeem_codes', label: 'Redeem codes', description: 'Enable code redemption.', category: 'Finance', enabled: true, is_default: false, overrides: 0 },
    ] };
  }
  if (path === '/admin/system/diagnostics') {
    return { generatedAt: iso(0), summary: { ok: 5, warn: 1, fail: 0 }, results: [
      { id: 'db', name: 'Database', category: 'core', status: 'healthy', message: 'Connected', latencyMs: 12 },
      { id: 'storage', name: 'Storage', category: 'core', status: 'healthy', message: 'Writable', latencyMs: 8 },
      { id: 'smtp', name: 'SMTP', category: 'mail', status: 'warn', message: 'Slow response', latencyMs: 940 },
      { id: 'video', name: 'Video provider', category: 'video', status: 'healthy', message: 'Reachable', latencyMs: 120 },
    ] };
  }
  if (path === '/admin/security/policies') {
    return { policies: ['vpn', 'proxy', 'root', 'screenshot'].map((d, i) => ({ id: `p${i}`, detection_type: d, action: ['block_login', 'warn_only', 'block_video', 'log_only'][i], enabled: i !== 3, updated_at: iso(i) })), vpn_whitelist: [{ id: 'w1', name: 'Office VPN', description: 'Staff network', created_at: iso(10) }] };
  }
  if (path === '/admin/maintenance') return { enabled: false, message: '' };
  if (path === '/admin/support-settings') return { settings: { whatsapp: { label: 'WhatsApp', value: '+201000000000', enabled: true }, email: { label: 'Email', value: 'help@example.com', enabled: true } } };
  if (path === '/platform/branding') return { branding: { app_name: 'MedAcademy', primary_color: '#3d9fff' } };
  if (path === '/platform/pages') return { pages: [{ key: 'terms', title: 'Terms', content: 'Terms text', published: true }, { key: 'privacy', title: 'Privacy', content: 'Privacy text', published: true }] };
  if (path === '/admin/app-updates') return { platforms: [{ platform: 'android', min_version: '2.0.0', latest_version: '2.0.1', mode: 'optional', url: '', notes: '' }, { platform: 'ios', min_version: '2.0.0', latest_version: '2.0.1', mode: 'optional', url: '', notes: '' }] };
  if (path === '/users/me') return { user: currentUser() };
  return method === 'GET' ? {} : {};
}

export const MOCK_ENABLED = (import.meta.env.VITE_MOCK as string | undefined) === '1';

/** Design-review helper: ?as=doctor|admin|super_admin&theme=light|dark&lang=en|ar preloads a mock session. */
export function mockBootstrap(): void {
  if (!MOCK_ENABLED) return;
  const q = new URLSearchParams(window.location.search);
  try {
    const as = q.get('as');
    if (as) {
      sessionStorage.setItem(ROLE_KEY, as);
      sessionStorage.setItem('med_portal_refresh', 'mock-refresh');
    }
    const theme = q.get('theme');
    if (theme) localStorage.setItem('med_portal_theme', theme);
    const lang = q.get('lang');
    if (lang) localStorage.setItem('med_portal_lang', lang);
  } catch { /* ignore */ }
}
