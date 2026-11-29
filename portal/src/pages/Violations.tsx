import { useMemo, useState } from 'react';
import { Eraser, ShieldAlert, Smartphone, Users, Video } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDebounced, useDocumentTitle } from '../lib/hooks';
import { formatDate, formatNumber, ltr } from '../lib/format';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, PageHeader, Select, Spinner, StatCard, Table, useToast,
} from '../components/ui';

interface Violation {
  id: string; user_id: string; violation_type: string; strike_count: number; action_taken: string;
  platform: string | null; installation_id: string | null; created_at: string;
}
interface Person { id: string; full_name: string | null; email: string | null; role: string | null; violation_count: number | null; strike_count: number | null; is_suspended: number | boolean | null }

const TYPE_KEYS: Record<string, string> = { screenshot_detected: 'vio.screenshot', screen_recording_detected: 'vio.recording' };

export default function Violations() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  useDocumentTitle(t('vio.title'));
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim().toLowerCase(), 250);
  const [filter, setFilter] = useState('all');
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload } = useAsync(async (signal) => {
    const rows = await api.get<Violation[]>('/api/content_protection_violations', { order: 'created_at.desc', limit: 500 }, signal);
    const list = Array.isArray(rows) ? rows : [];
    const ids = [...new Set(list.map((r) => r.user_id).filter(Boolean))];
    const people: Record<string, Person> = {};
    if (ids.length) {
      const ps = await api.get<Person[]>('/api/profiles', { select: 'id,full_name,email,role,violation_count,strike_count,is_suspended', id: `in.(${ids.join(',')})` }, signal);
      (Array.isArray(ps) ? ps : []).forEach((p) => { people[p.id] = p; });
    }
    return { list, people };
  }, []);

  const rows = useMemo(() => (data?.list ?? []).filter((v) => {
    const p = data?.people[v.user_id];
    const okSearch = !q || (p?.full_name ?? '').toLowerCase().includes(q) || (p?.email ?? '').toLowerCase().includes(q);
    const okFilter = filter === 'all' || (filter === 'suspended' ? Boolean(p?.is_suspended) : v.violation_type === filter);
    return okSearch && okFilter;
  }), [data, q, filter]);

  const stats = useMemo(() => {
    const list = data?.list ?? [];
    return {
      total: list.length,
      users: new Set(list.map((v) => v.user_id)).size,
      shots: list.filter((v) => v.violation_type === 'screenshot_detected').length,
      recs: list.filter((v) => v.violation_type === 'screen_recording_detected').length,
    };
  }, [data]);

  const reset = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.post('/rpc/admin-reset-violations', { user_id: confirm.id });
      notify(t('vio.done'), 'success'); setConfirm(null); reload();
    } catch (e) { notify(errorMessage(e), 'error'); setConfirm(null); } finally { setBusy(false); }
  };

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader title={t('vio.title')} subtitle={t('vio.subtitle')} />
      <div className="stats-grid">
        <StatCard label={t('vio.total')} value={formatNumber(stats.total, lang)} icon={<ShieldAlert size={20} />} tone="red" />
        <StatCard label={t('vio.users')} value={formatNumber(stats.users, lang)} icon={<Users size={20} />} tone="amber" />
        <StatCard label={t('vio.screenshot')} value={formatNumber(stats.shots, lang)} icon={<Smartphone size={20} />} />
        <StatCard label={t('vio.recording')} value={formatNumber(stats.recs, lang)} icon={<Video size={20} />} tone="violet" />
      </div>
      <Card padded={false}>
        <div className="toolbar padded-head">
          <Input placeholder={t('adm.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t('vio.type')}>
            <option value="all">{t('common.all')}</option>
            <option value="screenshot_detected">{t('vio.screenshot')}</option>
            <option value="screen_recording_detected">{t('vio.recording')}</option>
            <option value="suspended">{t('adm.suspended')}</option>
          </Select>
        </div>
        {rows.length === 0 ? <EmptyState /> : (
          <Table>
            <thead><tr><th>{t('enr.user')}</th><th>{t('vio.type')}</th><th>{t('vio.strikes')}</th><th>{t('vio.action')}</th><th>{t('vio.platform')}</th><th>{t('vio.when')}</th><th /></tr></thead>
            <tbody>
              {rows.map((v) => {
                const p = data?.people[v.user_id];
                const name = p?.full_name || p?.email || v.user_id.slice(0, 8);
                return (
                  <tr key={v.id}>
                    <td className="user-name"><strong>{name}</strong>{p?.email && <div className="muted small">{ltr(p.email)}</div>}</td>
                    <td><Badge tone="amber">{t(TYPE_KEYS[v.violation_type] ?? 'vio.other')}</Badge></td>
                    <td>{formatNumber(v.strike_count, lang)}</td>
                    <td><Badge tone={v.action_taken === 'suspend' ? 'red' : 'slate'}>{t(`vio.act.${v.action_taken}`, v.action_taken)}</Badge></td>
                    <td>{v.platform ?? '-'}</td>
                    <td>{formatDate(v.created_at, lang, true)}</td>
                    <td><Button icon={<Eraser size={14} />} onClick={() => setConfirm({ id: v.user_id, name })}>{t('vio.reset')}</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <ConfirmDialog open={confirm !== null} busy={busy} tone="primary" title={t('vio.reset')} message={`${confirm?.name ?? ''}: ${t('vio.resetMsg')}`}
        confirmLabel={t('vio.reset')} onConfirm={reset} onCancel={() => setConfirm(null)} />
    </>
  );
}
