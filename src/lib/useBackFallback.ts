import { useProfileStore } from '@/lib/store';

/**
 * Header-back fallback for screens shared by Admin and Super Admin.
 * Super Admin gets the hub that owns the screen; every other role keeps the
 * admin dashboard. (Replaces the per-screen "sa-*" wrapper files that only
 * differed by this value.)
 */
export function useBackFallback(superAdminPath: string, otherPath = '/admin-overview'): string {
  const role = useProfileStore(s => (s as any).profile?.role);
  return role === 'super_admin' ? superAdminPath : otherPath;
}
