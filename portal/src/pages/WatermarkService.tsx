import { CheckCircle2, HelpCircle, RefreshCw, TriangleAlert, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatDate } from '../lib/format';
import { Badge, Button, Card, ErrorState, PageHeader, Spinner } from '../components/ui';

type Status = 'ok' | 'warning' | 'down' | 'unknown';
interface Check {
  id: string; name: string; status: Status; message: string;
  latency_ms?: number; workers?: number; queued?: number; processing?: number; succeeded?: number;
  ready?: number; failed?: number; stuck?: number; failed_24h?: number;
  last_ready_at?: string | null; last_error?: string | null;
}
interface Report { generated_at: string; overall: Status; checks: Check[] }

const TONE: Record<Status, 'green' | 'amber' | 'red' | 'slate'> = { ok: 'green', warning: 'amber', down: 'red', unknown: 'slate' };

/** Every row is a real probe made by GET /admin/system/watermark-service; nothing is hard-coded green. */
export default function WatermarkService() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('wm.title'));
  const { data, loading, error, reload } = useAsync(
    (signal) => api.get<Report>('/admin/system/watermark-service', undefined, signal), []);

  if (loading) return <Spinner />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const Icon = (s: Status) => (s === 'ok' ? CheckCircle2 : s === 'warning' ? TriangleAlert : s === 'down' ? XCircle : HelpCircle);
  const OverallIcon = Icon(data.overall);
  const details = (c: Check): string[] => {
    const out: string[] = [];
    if (c.latency_ms !== undefined) out.push(`${t('wm.latency')}: ${c.latency_ms} ms`);
    if (c.id === 'workers' && c.workers !== undefined) {
      out.push(`${t('wm.workers')}: ${c.workers} · ${t('wm.queued')} ${c.queued ?? 0} · ${t('wm.processing')} ${c.processing ?? 0} · ${t('wm.done')} ${c.succeeded ?? 0} · ${t('wm.failed')} ${c.failed ?? 0}`);
    }
    if (c.id === 'script') {
      out.push(`${t('wm.jobs')}: ${t('wm.queued')} ${c.queued ?? 0} · ${t('wm.processing')} ${c.processing ?? 0} · ${t('wm.ready')} ${c.ready ?? 0} · ${t('wm.failed')} ${c.failed ?? 0}`);
      out.push(`${t('wm.stuck')}: ${c.stuck ?? 0} · ${t('wm.failed24')}: ${c.failed_24h ?? 0}`);
      out.push(`${t('wm.lastReady')}: ${c.last_ready_at ? formatDate(c.last_ready_at, lang, true) : t('wm.never')}`);
      if (c.last_error) out.push(`${t('wm.lastError')}: ${c.last_error}`);
    }
    return out;
  };

  return (
    <>
      <PageHeader
        title={t('wm.title')}
        subtitle={t('wm.subtitle')}
        actions={<Button icon={<RefreshCw size={16} />} onClick={reload}>{t('wm.run')}</Button>}
      />
      <div className="system-summary">
        <div className={data.overall === 'ok' ? 'healthy' : 'failing'}>
          <OverallIcon size={22} />
          <div>
            <strong>{t(`wm.overall.${data.overall}`)}</strong>
            <span className="muted small">{t('system.generated')} {formatDate(data.generated_at, lang, true)}</span>
          </div>
        </div>
      </div>
      <div className="system-grid">
        {data.checks.map((c) => {
          const I = Icon(c.status);
          return (
            <Card key={c.id} className="system-card">
              <div className="system-card-head">
                <div className="system-icon"><I size={17} /></div>
                <div><strong>{t(`wm.check.${c.id}`)}</strong></div>
                <Badge tone={TONE[c.status]}>{t(`wm.status.${c.status}`)}</Badge>
              </div>
              <p className="small">{c.message}</p>
              {details(c).map((d, i) => <p key={i} className="muted small">{d}</p>)}
            </Card>
          );
        })}
      </div>
    </>
  );
}
