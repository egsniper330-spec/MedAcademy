/**
 * watermark-service.tsx: Super Admin status page for the external PDF watermark VPS.
 * Every row is a real probe made by GET /admin/system/watermark-service
 * (WatermarkServiceController): VPS reachability over pinned TLS, the service's
 * /readyz (engine test), the signed worker/queue stats and the cPanel-side job queue.
 * Nothing is hard-coded green: an unreachable or failing probe shows red.
 */
import { useState, useCallback } from 'react';
import { View, Text, ScrollView, useColorScheme, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { CheckCircle, XCircle, AlertTriangle, HelpCircle } from 'lucide-react-native';
import { backendClient } from '@/client/backendClient';
import { NeuCard } from '@/components/NeuCard';
import { NeuButton } from '@/components/NeuButton';
import { neuColors, useLayout, safeBottom, mutedTextStyle } from '@/lib/neu';
import { PageHeader } from '@/components/PageHeader';
import { useBackFallback } from '@/lib/useBackFallback';

type Status = 'ok' | 'warning' | 'down' | 'unknown';
interface Check { id: string; name: string; status: Status; message: string; latency_ms?: number;
  days_left?: number; workers?: number; queued?: number; processing?: number; succeeded?: number;
  ready?: number; failed?: number; stuck?: number; failed_24h?: number; last_ready_at?: string | null; last_error?: string | null }
interface Report { generated_at: string; overall: Status; checks: Check[] }

const COLOR: Record<Status, string> = { ok: '#16A34A', warning: '#D97706', down: '#DC2626', unknown: '#6B7280' };
const ICON: Record<Status, any> = { ok: CheckCircle, warning: AlertTriangle, down: XCircle, unknown: HelpCircle };
const OVERALL: Record<Status, string> = {
  ok: 'Watermark service is working', warning: 'Working, with warnings',
  down: 'Watermark service has a problem', unknown: 'Could not fully check',
};

export default function WatermarkServicePage() {
  const back = useBackFallback('/sa-security');
  const isDark = useColorScheme() === 'dark';
  const c = isDark ? neuColors.dark : neuColors.light;
  const layout = useLayout();
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await backendClient.functions.invoke('watermark-service-health', { method: 'GET' });
    if (error || !data || !Array.isArray((data as any).checks)) { setFailed(true); setReport(null); }
    else { setFailed(false); setReport(data as Report); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { setLoading(true); load(); }, [load]));
  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  const detail = (k: Check): string[] => {
    const out: string[] = [];
    if (k.latency_ms !== undefined) out.push(`Response time: ${k.latency_ms} ms`);
    if (k.id === 'workers' && k.workers !== undefined)
      out.push(`Workers: ${k.workers} · queued ${k.queued ?? 0} · processing ${k.processing ?? 0} · done ${k.succeeded ?? 0} · failed ${k.failed ?? 0}`);
    if (k.id === 'script') {
      out.push(`Jobs: queued ${k.queued ?? 0} · processing ${k.processing ?? 0} · ready ${k.ready ?? 0} · failed ${k.failed ?? 0}`);
      out.push(`Stuck: ${k.stuck ?? 0} · failed in 24h: ${k.failed_24h ?? 0}`);
      out.push(`Last successful copy: ${k.last_ready_at ?? 'never'}`);
      if (k.last_error) out.push(`Last error: ${k.last_error}`);
    }
    return out;
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.base }}
      contentContainerStyle={{ paddingBottom: safeBottom(layout.insets.bottom) }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.primary} />}>
      <PageHeader title="Watermark Service" subtitle="External VPS, engine and worker status" accentColor="#0EA5E9" showBack backFallback={back} />
      <View style={{ padding: layout.screenPx }}>
        {loading ? <ActivityIndicator color={c.primary} style={{ marginTop: 40 }} /> : failed || !report ? (
          <NeuCard style={{ padding: 16 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: COLOR.down }}>Could not run the check</Text>
            <Text style={{ fontSize: 13, color: c.text, marginTop: 6 }}>The API server did not return a status report. Pull down to retry.</Text>
          </NeuCard>
        ) : (
          <>
            <NeuCard radius={22} style={{ padding: 16, marginBottom: 16 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: COLOR[report.overall] }}>{OVERALL[report.overall]}</Text>
              <Text style={{ fontSize: 12, ...mutedTextStyle(c, 0.5), marginTop: 3 }}>
                Checked {new Date(report.generated_at).toLocaleString('en-US')}
              </Text>
            </NeuCard>
            {report.checks.map(k => {
              const Icon = ICON[k.status] ?? HelpCircle; const col = COLOR[k.status] ?? COLOR.unknown;
              return (
                <NeuCard key={k.id} style={{ marginBottom: 10, padding: 16 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: `${col}20`, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                      <Icon size={20} color={col} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: c.text }}>{k.name}</Text>
                  </View>
                  <Text style={{ fontSize: 13, color: c.text, marginTop: 10 }}>{k.message}</Text>
                  {detail(k).map((d, i) => (
                    <Text key={i} style={{ fontSize: 12, ...mutedTextStyle(c, 0.55), marginTop: 3 }}>{d}</Text>
                  ))}
                </NeuCard>
              );
            })}
            <NeuButton label="Check again" onPress={onRefresh} />
          </>
        )}
      </View>
    </ScrollView>
  );
}
