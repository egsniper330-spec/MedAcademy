import { Database, HardDrive, FolderOpen, Table2 } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatBytes as fb, formatDate, formatNumber, ltr } from '../lib/format';
import { Button, Card, ErrorState, PageHeader, Spinner, StatCard, Table } from '../components/ui';

interface Stats {
  disk: { total_bytes: number; free_bytes: number; used_bytes: number; used_pct: number } | null;
  disk_unavailable_reason: string | null;
  measured_root_label?: string;
  uploads: { total_bytes: number; buckets: { name: string; bytes: number; files: number }[] };
  database: { total_bytes: number; table_count: number; largest_tables: { name: string; bytes: number }[] } | null;
  database_unavailable_reason: string | null;
  checked_at: string;
}

function Bar({ value, max }: { value: number; max: number }) {
  return <div className="bar-track"><div className="bar-fill" style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%` }} /></div>;
}

const formatBytes = (n: number) => ltr(fb(n));

export default function Storage() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('stor.title'));
  const { data, loading, error, reload } = useAsync((signal) => api.get<Stats>('/storage/stats', undefined, signal), []);
  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;
  const buckets = [...data.uploads.buckets].sort((a, b) => b.bytes - a.bytes);
  const maxBucket = Math.max(1, ...buckets.map((b) => b.bytes));
  const tables = data.database?.largest_tables ?? [];
  const maxTable = Math.max(1, ...tables.map((x) => x.bytes));
  const files = buckets.reduce((s, b) => s + b.files, 0);

  return (
    <>
      <PageHeader
        title={t('stor.title')}
        subtitle={`${t('stor.subtitle')} ${formatDate(data.checked_at, lang, true)}`}
        actions={<Button onClick={reload}>{t('wm.run')}</Button>}
      />
      <div className="stats-grid">
        <StatCard label={t('stor.disk')} value={data.disk ? `${formatNumber(Math.round(data.disk.used_pct), lang)}%` : '-'}
          hint={data.disk ? ltr(`${fb(data.disk.used_bytes)} / ${fb(data.disk.total_bytes)}`) : (data.disk_unavailable_reason ?? '')}
          icon={<HardDrive size={20} />} tone={data.disk && data.disk.used_pct > 85 ? 'red' : 'blue'} />
        <StatCard label={t('stor.free')} value={data.disk ? formatBytes(data.disk.free_bytes) : '-'} icon={<HardDrive size={20} />} tone="green" />
        <StatCard label={t('stor.uploads')} value={formatBytes(data.uploads.total_bytes)} hint={`${formatNumber(files, lang)} ${t('stor.files')}`} icon={<FolderOpen size={20} />} tone="violet" />
        <StatCard label={t('stor.database')} value={data.database ? formatBytes(data.database.total_bytes) : '-'}
          hint={data.database ? `${formatNumber(data.database.table_count, lang)} ${t('stor.tables')}` : (data.database_unavailable_reason ?? '')}
          icon={<Database size={20} />} tone="amber" />
      </div>
      {data.measured_root_label && <p className="muted small">{data.measured_root_label}</p>}

      <Card padded={false}>
        <div className="card-head padded-head"><h2>{t('stor.buckets')}</h2></div>
        <Table>
          <thead><tr><th>{t('stor.bucket')}</th><th>{t('stor.size')}</th><th>{t('stor.files')}</th></tr></thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.name}>
                <td><strong className="mono">{b.name}</strong></td>
                <td><div className="bar-cell"><span>{formatBytes(b.bytes)}</span><Bar value={b.bytes} max={maxBucket} /></div></td>
                <td>{formatNumber(b.files, lang)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {tables.length > 0 && (
        <Card padded={false}>
          <div className="card-head padded-head"><h2><Table2 size={16} /> {t('stor.largest')}</h2></div>
          <Table>
            <thead><tr><th>{t('stor.table')}</th><th>{t('stor.size')}</th></tr></thead>
            <tbody>
              {tables.map((x) => (
                <tr key={x.name}>
                  <td><strong className="mono">{x.name}</strong></td>
                  <td><div className="bar-cell"><span>{formatBytes(x.bytes)}</span><Bar value={x.bytes} max={maxTable} /></div></td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
