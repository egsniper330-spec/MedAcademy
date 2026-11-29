import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, CalendarDays, Download, MinusCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { downloadCsv, formatDate, formatNumber, ltr } from '../lib/format';
import { kindOf, LEDGER_TYPES, type LedgerRow } from '../lib/credits';
import { Button, Card, EmptyState, ErrorState, PageHeader, Pagination, Spinner, StatCard, Table } from '../components/ui';

const PER_PAGE = 25;

export default function CreditLedger() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('ledger.title'));
  const [type, setType] = useState('');
  const [doctor, setDoctor] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const { data, loading, error, reload } = useAsync(async (signal) => {
    const rows = await api.get<LedgerRow[]>('/api/credit_ledger_view', { order: 'created_at.desc', limit: 2000 }, signal);
    return Array.isArray(rows) ? rows : [];
  }, []);

  const doctors = useMemo(() => {
    const map = new Map<string, string>();
    (data ?? []).forEach((r) => { if (r.doctor_id) map.set(r.doctor_id, r.doctor_name || r.doctor_email || r.doctor_id.slice(0, 8)); });
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const filtered = useMemo(() => (data ?? []).filter((r) => {
    if (type && r.transaction_type !== type) return false;
    if (doctor && r.doctor_id !== doctor) return false;
    const day = r.created_at.slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  }), [data, type, doctor, from, to]);

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const sum = (rows: LedgerRow[], k: 'add' | 'use' | 'remove') =>
      rows.filter((r) => kindOf(r.transaction_type) === k).reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0);
    return {
      added: sum(filtered, 'add'), used: sum(filtered, 'use'), removed: sum(filtered, 'remove'),
      today: filtered.filter((r) => r.created_at.slice(0, 10) === today).length,
    };
  }, [filtered]);

  const pages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const current = Math.min(page, pages);
  const slice = filtered.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const set = (fn: () => void) => { fn(); setPage(1); };

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader
        title={t('ledger.title')}
        subtitle={t('ledger.subtitle')}
        actions={(
          <Button
            icon={<Download size={16} />}
            disabled={filtered.length === 0}
            onClick={() => downloadCsv('credit-ledger.csv', filtered.map((r) => ({
              date: r.created_at, type: r.transaction_type, doctor: r.doctor_name, amount: r.amount,
              balance_after: r.balance_after, by: r.performed_by_name, course: r.course_title, student: r.student_name, notes: r.notes,
            })))}
          >{t('common.export')}</Button>
        )}
      />
      <div className="stats-grid">
        <StatCard label={t('ledger.added')} value={formatNumber(stats.added, lang)} icon={<ArrowUpCircle size={20} />} tone="green" />
        <StatCard label={t('ledger.used')} value={formatNumber(stats.used, lang)} icon={<ArrowDownCircle size={20} />} tone="amber" />
        <StatCard label={t('ledger.removed')} value={formatNumber(stats.removed, lang)} icon={<MinusCircle size={20} />} tone="red" />
        <StatCard label={t('ledger.today')} value={formatNumber(stats.today, lang)} icon={<CalendarDays size={20} />} tone="violet" />
      </div>

      <Card padded={false}>
        <div className="toolbar toolbar-wrap">
          <select value={type} onChange={(e) => set(() => setType(e.target.value))} aria-label={t('credits.type')}>
            <option value="">{t('credits.type')}: {t('common.all')}</option>
            {LEDGER_TYPES.map((x) => <option key={x} value={x}>{t(`credits.type.${x}`, x)}</option>)}
          </select>
          <select value={doctor} onChange={(e) => set(() => setDoctor(e.target.value))} aria-label={t('credits.doctor')}>
            <option value="">{t('credits.doctor')}: {t('common.all')}</option>
            {doctors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <input type="date" value={from} onChange={(e) => set(() => setFrom(e.target.value))} aria-label={t('ledger.from')} />
          <input type="date" value={to} onChange={(e) => set(() => setTo(e.target.value))} aria-label={t('ledger.to')} />
        </div>
        {filtered.length === 0 ? <EmptyState /> : (
          <>
            <Table>
              <thead>
                <tr>
                  <th>{t('credits.type')}</th><th>{t('credits.doctor')}</th><th>{t('credits.amount')}</th>
                  <th>{t('ledger.by')}</th><th>{t('credits.notes')}</th><th>{t('audit.when')}</th>
                </tr>
              </thead>
              <tbody>
                {slice.map((r) => (
                  <tr key={r.id}>
                    <td><span className="code">{t(`credits.type.${r.transaction_type}`, r.transaction_type)}</span></td>
                    <td>{r.doctor_id ? <Link to={`/credit-history?doctor=${r.doctor_id}`}>{r.doctor_name || r.doctor_email || r.doctor_id.slice(0, 8)}</Link> : '-'}</td>
                    <td className={kindOf(r.transaction_type) === 'add' ? 'positive' : 'negative'}>
                      {ltr(`${kindOf(r.transaction_type) === 'add' ? '+' : '-'}${formatNumber(Math.abs(Number(r.amount)), lang)}`)}
                    </td>
                    <td>{r.performed_by_name ?? '-'}</td>
                    <td>{r.notes ?? r.course_title ?? r.student_name ?? '-'}</td>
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
