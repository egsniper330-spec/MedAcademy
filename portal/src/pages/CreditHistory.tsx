import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Coins, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatDate, formatNumber, ltr } from '../lib/format';
import { kindOf, type DoctorSummary, type LedgerRow } from '../lib/credits';
import { Card, EmptyState, ErrorState, PageHeader, Select, Spinner, StatCard, Table } from '../components/ui';

export default function CreditHistory() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('hist.title'));
  const [params, setParams] = useSearchParams();
  const doctorId = params.get('doctor') ?? '';

  const summaries = useAsync(async (signal) => {
    const rows = await api.get<DoctorSummary[]>('/api/doctor_credit_summary', { limit: 500 }, signal);
    return Array.isArray(rows) ? rows : [];
  }, []);

  const ledger = useAsync(async (signal) => {
    if (!doctorId) return [] as LedgerRow[];
    const rows = await api.get<LedgerRow[]>('/api/credit_ledger_view', { order: 'created_at.desc', limit: 2000 }, signal);
    return (Array.isArray(rows) ? rows : []).filter((r) => r.doctor_id === doctorId);
  }, [doctorId]);

  const doctor = useMemo(() => (summaries.data ?? []).find((d) => d.id === doctorId) ?? null, [summaries.data, doctorId]);

  if (summaries.loading) return <Spinner label={t('common.loading')} />;
  if (summaries.error) return <ErrorState message={summaries.error} onRetry={summaries.reload} />;

  return (
    <>
      <PageHeader title={t('hist.title')} subtitle={t('hist.subtitle')} />
      <Card>
        <Select label={t('credits.doctor')} value={doctorId} onChange={(e) => setParams(e.target.value ? { doctor: e.target.value } : {})}>
          <option value="">{t('hist.pick')}</option>
          {(summaries.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.full_name} · {d.email}</option>)}
        </Select>
      </Card>

      {doctor && (
        <div className="stats-grid">
          <StatCard label={t('hist.received')} value={formatNumber(doctor.total_received, lang)} icon={<Coins size={20} />} tone="green" />
          <StatCard label={t('credits.consumed')} value={formatNumber(doctor.total_used, lang)} icon={<Wallet size={20} />} tone="amber" />
          <StatCard label={t('hist.removed')} value={formatNumber(Number(doctor.total_removed) + Number(doctor.total_refunded), lang)} icon={<Wallet size={20} />} tone="red" />
          <StatCard label={t('credits.balance')} value={formatNumber(doctor.current_balance, lang)} icon={<Wallet size={20} />} tone="violet" />
        </div>
      )}

      {!doctorId ? <Card><EmptyState title={t('hist.pick')} /></Card> : ledger.loading ? <Spinner /> : ledger.error ? (
        <ErrorState message={ledger.error} onRetry={ledger.reload} />
      ) : (
        <Card padded={false}>
          <div className="card-head padded-head"><h2>{t('hist.timeline')}</h2></div>
          {(ledger.data ?? []).length === 0 ? <EmptyState /> : (
            <Table>
              <thead>
                <tr><th>{t('audit.when')}</th><th>{t('credits.type')}</th><th>{t('credits.amount')}</th><th>{t('ledger.by')}</th><th>{t('credits.notes')}</th></tr>
              </thead>
              <tbody>
                {(ledger.data ?? []).map((r) => (
                  <tr key={r.id}>
                    <td>{formatDate(r.created_at, lang, true)}</td>
                    <td><span className="code">{t(`credits.type.${r.transaction_type}`, r.transaction_type)}</span></td>
                    <td className={kindOf(r.transaction_type) === 'add' ? 'positive' : 'negative'}>
                      {ltr(`${kindOf(r.transaction_type) === 'add' ? '+' : '-'}${formatNumber(Math.abs(Number(r.amount)), lang)}`)}
                    </td>
                    <td>{r.performed_by_name ?? '-'}</td>
                    <td>{r.notes ?? r.course_title ?? r.student_name ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
