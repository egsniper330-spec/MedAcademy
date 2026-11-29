import { useMemo, useState } from 'react';
import { CreditCard, Download, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { downloadCsv, formatDate, formatNumber, ltr } from '../lib/format';
import { kindOf, type LedgerRow } from '../lib/credits';
import {
  Badge, Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Spinner, StatCard, Table, Tabs,
} from '../components/ui';

interface Profile {
  id: string; full_name: string | null; email: string | null; phone_e164?: string | null;
  role: string; status: string; created_at: string;
}
type Tab = 'credits' | 'users';
const PER_PAGE = 25;
const isoDay = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };

export default function Reports() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('rep.title'));
  const [tab, setTab] = useState<Tab>('credits');
  const [from, setFrom] = useState(isoDay(-90));
  const [to, setTo] = useState(isoDay(0));
  const [page, setPage] = useState(1);

  const { data, loading, error, reload } = useAsync(async (signal) => {
    const [ledger, profiles] = await Promise.all([
      api.get<LedgerRow[]>('/api/credit_ledger_view', { order: 'created_at.desc', limit: 2000 }, signal),
      api.get<Profile[]>('/api/profiles', { order: 'created_at.desc', limit: 2000 }, signal),
    ]);
    return { ledger: Array.isArray(ledger) ? ledger : [], profiles: Array.isArray(profiles) ? profiles : [] };
  }, []);

  const inRange = (value: string) => { const d = value.slice(0, 10); return (!from || d >= from) && (!to || d <= to); };
  const credits = useMemo(() => (data?.ledger ?? []).filter((r) => inRange(r.created_at)), [data, from, to]);
  const users = useMemo(() => (data?.profiles ?? []).filter((r) => inRange(r.created_at)), [data, from, to]);

  const creditTotals = useMemo(() => {
    const sum = (k: 'add' | 'use' | 'remove') => credits.filter((r) => kindOf(r.transaction_type) === k)
      .reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
    return { add: sum('add'), use: sum('use'), remove: sum('remove') };
  }, [credits]);

  const rows = tab === 'credits' ? credits : users;
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const current = Math.min(page, pages);
  const start = (current - 1) * PER_PAGE;

  const exportCsv = () => {
    if (tab === 'credits') {
      downloadCsv(`credits-report-${from}-${to}.csv`, credits.map((r) => ({
        date: r.created_at, type: r.transaction_type, doctor: r.doctor_name, email: r.doctor_email, amount: r.amount, notes: r.notes,
      })));
    } else {
      downloadCsv(`users-report-${from}-${to}.csv`, users.map((r) => ({
        name: r.full_name, email: r.email, phone: r.phone_e164, role: r.role, status: r.status, joined: r.created_at,
      })));
    }
  };

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader
        title={t('rep.title')}
        subtitle={t('rep.subtitle')}
        actions={<Button icon={<Download size={16} />} disabled={rows.length === 0} onClick={exportCsv}>{t('common.export')}</Button>}
      />
      <Tabs<Tab>
        value={tab}
        onChange={(v) => { setTab(v); setPage(1); }}
        options={[{ value: 'credits', label: t('rep.credits') }, { value: 'users', label: t('rep.users') }]}
      />
      <div className="stats-grid three">
        {tab === 'credits' ? (
          <>
            <StatCard label={t('ledger.added')} value={formatNumber(creditTotals.add, lang)} icon={<CreditCard size={20} />} tone="green" />
            <StatCard label={t('ledger.used')} value={formatNumber(creditTotals.use, lang)} icon={<CreditCard size={20} />} tone="amber" />
            <StatCard label={t('ledger.removed')} value={formatNumber(creditTotals.remove, lang)} icon={<CreditCard size={20} />} tone="red" />
          </>
        ) : (
          <>
            <StatCard label={t('rep.newUsers')} value={formatNumber(users.length, lang)} icon={<Users size={20} />} />
            <StatCard label={t('rep.students')} value={formatNumber(users.filter((u) => u.role === 'student').length, lang)} icon={<Users size={20} />} tone="green" />
            <StatCard label={t('rep.staff')} value={formatNumber(users.filter((u) => u.role !== 'student').length, lang)} icon={<Users size={20} />} tone="violet" />
          </>
        )}
      </div>

      <Card padded={false}>
        <div className="toolbar toolbar-wrap">
          <input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1); }} aria-label={t('ledger.from')} />
          <input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1); }} aria-label={t('ledger.to')} />
          <span className="muted small">{formatNumber(rows.length, lang)} {t('rep.rows')}</span>
        </div>
        {rows.length === 0 ? <EmptyState /> : tab === 'credits' ? (
          <>
            <Table>
              <thead><tr><th>{t('credits.type')}</th><th>{t('credits.doctor')}</th><th>{t('credits.amount')}</th><th>{t('credits.notes')}</th><th>{t('audit.when')}</th></tr></thead>
              <tbody>
                {credits.slice(start, start + PER_PAGE).map((r) => (
                  <tr key={r.id}>
                    <td><span className="code">{t(`credits.type.${r.transaction_type}`, r.transaction_type)}</span></td>
                    <td>{r.doctor_name ?? '-'}</td>
                    <td>{formatNumber(Math.abs(Number(r.amount)), lang)}</td>
                    <td>{r.notes ?? r.course_title ?? '-'}</td>
                    <td>{formatDate(r.created_at, lang, true)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={current} pages={pages} onChange={setPage} />
          </>
        ) : (
          <>
            <Table>
              <thead><tr><th>{t('enr.user')}</th><th>{t('enr.email')}</th><th>{t('enr.role')}</th><th>{t('enr.status')}</th><th>{t('rep.joined')}</th></tr></thead>
              <tbody>
                {users.slice(start, start + PER_PAGE).map((r) => (
                  <tr key={r.id}>
                    <td className="user-name"><strong>{r.full_name ?? '-'}</strong></td>
                    <td>{r.email ? ltr(r.email) : '-'}</td>
                    <td><Badge value={r.role} /></td>
                    <td><Badge value={r.status} /></td>
                    <td>{formatDate(r.created_at, lang, true)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={current} pages={pages} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
