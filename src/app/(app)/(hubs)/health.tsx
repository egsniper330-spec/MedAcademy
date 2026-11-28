import { useCallback, useState } from 'react';
import {
  View, Text, ScrollView, useColorScheme, RefreshControl,
  ActivityIndicator, Pressable,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { DashboardHeader } from '@/components/DashboardHeader';
import {
  Activity, Database, Users, Server, RefreshCw,
  Trash2, CheckCircle, XCircle, Clock, FileX, Film,
  Smartphone, AlertTriangle, Wrench, ChevronDown, ChevronUp,
} from 'lucide-react-native';
import { getAdminStats } from '@/lib/api';
import { backendClient } from '@/client/backendClient';
import { NeuCard } from '@/components/NeuCard';
import { NeuButton } from '@/components/NeuButton';
import { neuColors, neuFlatStyle, useLayout, safeBottom, mutedTextStyle } from '@/lib/neu';
import { useToast } from '@/components/Toast';
import { logAndParse } from '@/lib/parseError';

interface ServiceHealth {
  name: string; status: 'healthy' | 'degraded' | 'down';
  latency?: number; icon: any; color: string;
}

interface DeletionStats {
  trashed_users: number; deleted_users: number; blocked_users: number;
  total_courses: number; total_devices: number;
}

const ROLE_LABEL: Record<string, string> = {
  student: 'Student', doctor: 'Doctor', admin: 'Admin', super_admin: 'Super Admin',
};
const ROLE_COLOR: Record<string, string> = {
  student: '#6366F1', doctor: '#0EA5E9', admin: '#F59E0B', super_admin: '#EF4444',
};
const STATUS_COLOR: Record<string, string> = {
  completed: '#16A34A', failed: '#EF4444', queued: '#D97706',
  deleting_db: '#0EA5E9', deleting_storage: '#0EA5E9', deleting_videos: '#0EA5E9',
  deleting_notifications: '#0EA5E9', deleting_auth: '#0EA5E9',
  cleaning_cache: '#6366F1',
};

export default function SuperAdminHealth() {
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const c    = isDark ? neuColors.dark : neuColors.light;
  const layout = useLayout();
  const flat = neuFlatStyle(isDark);
  const { showToast } = useToast();

  const [stats,          setStats]          = useState<any>(null);
  const [services,       setServices]       = useState<ServiceHealth[]>([]);
  const [deletionStats,  setDeletionStats]  = useState<DeletionStats | null>(null);
  const [loading,        setLoading]        = useState(true);
  const [refreshing,     setRefreshing]     = useState(false);
  const [repairing,      setRepairing]      = useState(false);
  const [showRecent,     setShowRecent]     = useState(false);

  // Real checks only: the API server's own /system-health report (database and
  // storage are tested server-side) plus the round trip time of that call.
  // The previous hard-coded "Edge Functions" and "Security polling" rows were
  // always green whatever happened, so they were removed.
  const checkServices = useCallback(async () => {
    const results: ServiceHealth[] = [];
    const started = Date.now();
    try {
      const { data, error } = await backendClient.functions.invoke('system-health', { method: 'GET' });
      const roundTrip = Date.now() - started;
      if (error || !data) throw error ?? new Error('empty');
      const subs = (data as any).subsystems ?? {};
      results.push({ name: 'API Server', status: (data as any).status === 'ok' ? 'healthy' : 'degraded', latency: roundTrip, icon: Activity, color: '#16A34A' });
      const icons: Record<string, any> = { database: Database, storage: Server };
      for (const key of Object.keys(subs)) {
        const sub = subs[key];
        const st = sub.status === 'ok' ? 'healthy' : sub.status === 'degraded' ? 'degraded' : 'down';
        results.push({ name: sub.name ?? key, status: st, latency: typeof sub.latencyMs === 'number' ? sub.latencyMs : undefined, icon: icons[key] ?? Server, color: st === 'healthy' ? '#16A34A' : st === 'degraded' ? '#D97706' : '#DC2626' });
      }
    } catch {
      results.push({ name: 'API Server', status: 'down', icon: Activity, color: '#DC2626' });
    }
    setServices(results);
  }, []);

  const loadDeletionStats = useCallback(async () => {
    const { data, error } = await backendClient.rpc('get_deletion_stats');
    if (!error && data) setDeletionStats(data as DeletionStats);
  }, []);

  const loadData = useCallback(async () => {
    await Promise.all([
      getAdminStats().then(setStats).catch(() => {}),
      checkServices(),
      loadDeletionStats(),
    ]);
    setLoading(false);
  }, [checkServices, loadDeletionStats]);

  useFocusEffect(useCallback(() => { setLoading(true); loadData(); }, [loadData]));

  const onRefresh = async () => { setRefreshing(true); await loadData(); setRefreshing(false); };

  const overallHealthy  = services.every(s => s.status === 'healthy');

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.base }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} />} contentContainerStyle={{ paddingBottom: safeBottom(layout.insets.bottom) }}
    >
      <DashboardHeader
        roleLabel="Real-time platform health monitoring"
        greeting="Health Center"
      />
      <View style={{ padding: layout.screenPx, paddingTop: 0 }}>

        {loading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* ── Overall Status Banner ── */}
            <NeuCard radius={22} style={{ padding: layout.screenPx, marginBottom: 20, flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: overallHealthy ? '#16A34A20' : '#DC262620', alignItems: 'center', justifyContent: 'center', marginRight: 16 }}>
                <Activity size={28} color={overallHealthy ? '#16A34A' : '#DC2626'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 18, fontWeight: '800', color: overallHealthy ? '#16A34A' : '#DC2626' }}>
                  {overallHealthy ? 'All Systems Operational' : 'Degraded Performance'}
                </Text>
                <Text style={{ fontSize: 12, ...mutedTextStyle(c, 0.5), marginTop: 3 }}>
                  Last checked: {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
                </Text>
              </View>
            </NeuCard>

            {/* ── Service Status ── */}
            <Text style={{ fontSize: 17, fontWeight: '700', color: c.text, marginBottom: 14 }}>
              Service Status
            </Text>
            {services.map(svc => (
              <NeuCard key={svc.name} style={{ marginBottom: 10, padding: 16, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: `${svc.color}20`, alignItems: 'center', justifyContent: 'center', marginRight: 14 }}>
                  <svc.icon size={22} color={svc.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: c.text }}>{svc.name}</Text>
                  {svc.latency !== undefined && svc.latency > 0 && (
                    <Text style={{ fontSize: 12, ...mutedTextStyle(c, 0.45), marginTop: 2 }}>
                      Latency: {svc.latency}ms
                    </Text>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: `${svc.color}18`, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: svc.color }} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: svc.color, textTransform: 'capitalize' }}>
                    {svc.status}
                  </Text>
                </View>
              </NeuCard>
            ))}

            {/* ── Accounts & Cleanup ──
                Numbers come straight from /analytics/deletion-stats (profiles by status,
                permanently deleted courses, registered devices). The old "Deletion Health"
                block tracked video-deletion jobs from the retired video library; its
                endpoint no longer exists, so it showed blanks and was removed. */}
            <Text style={{ fontSize: 17, fontWeight: '700', color: c.text, marginTop: 10, marginBottom: 14 }}>
              Accounts & Cleanup
            </Text>
            {deletionStats ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                {[
                  { label: 'In Trash',          value: deletionStats.trashed_users, icon: Trash2,      color: '#D97706' },
                  { label: 'Deleted Accounts',  value: deletionStats.deleted_users, icon: XCircle,     color: '#EF4444' },
                  { label: 'Blocked Accounts',  value: deletionStats.blocked_users, icon: AlertTriangle, color: '#DC2626' },
                  { label: 'Deleted Courses',   value: deletionStats.total_courses, icon: FileX,       color: '#7C3AED' },
                  { label: 'Devices',           value: deletionStats.total_devices, icon: Smartphone,  color: '#16A34A' },
                ].map(({ label, value, icon: Icon, color }) => (
                  <NeuCard key={label} style={{ flex: 1, minWidth: 140, alignItems: 'center', padding: 16 }}>
                    <Icon size={22} color={color} style={{ marginBottom: 6 }} />
                    <Text style={{ fontSize: 26, fontWeight: '900', color }}>{value}</Text>
                    <Text style={{ fontSize: 11, ...mutedTextStyle(c, 0.5), marginTop: 4, textAlign: 'center' }}>{label}</Text>
                  </NeuCard>
                ))}
              </View>
            ) : (
              <NeuCard style={{ padding: layout.screenPx, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, ...mutedTextStyle(c, 0.4) }}>Could not load these numbers</Text>
              </NeuCard>
            )}

            {/* ── Platform Statistics ── */}
            {stats && (
              <>
                <Text style={{ fontSize: 17, fontWeight: '700', color: c.text, marginBottom: 14, marginTop: 8 }}>
                  Platform Statistics
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {[
                    { label: 'Total Users',    value: stats.totalUsers,   color: c.primary },
                    { label: 'Courses', value: stats.totalCourses, color: '#7C3AED' },
                    { label: 'Students',       value: stats.totalStudents, color: '#D97706' },
                    { label: 'Doctors',        value: stats.totalDoctors,  color: '#16A34A' },
                  ].map(({ label, value, color }) => (
                    <NeuCard key={label} style={{ flex: 1, minWidth: 130, alignItems: 'center', padding: 16 }}>
                      <Text style={{ fontSize: 28, fontWeight: '900', color }}>{value}</Text>
                      <Text style={{ fontSize: 12, ...mutedTextStyle(c, 0.5), marginTop: 4, textAlign: 'center' }}>{label}</Text>
                    </NeuCard>
                  ))}
                </View>
              </>
            )}

            <NeuButton label="Refresh Health Check" onPress={onRefresh} variant="secondary" fullWidth style={{ marginTop: 20 }} />
          </>
        )}
      </View>
    </ScrollView>
  );
}
