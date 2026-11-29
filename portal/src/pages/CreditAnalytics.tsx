import { useMemo } from 'react';
import { Activity, Coins, Users, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatNumber } from '../lib/format';
import { kindOf, type DoctorSummary, type LedgerRow } from '../lib/credits';
import { Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard, Table } from '../components/ui';

const MONTHS = 12;

export default function CreditAnalytics() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('canal.title'));
  const { data, loading, error, reload } = useAsync(async (signal) => {
    const [ledger, doctors] = await Promise.all([
      api.get<LedgerRow[]>('/api/credit_ledger_view', { order: 'created_at.desc', limit: 2000 }, signal),
      api.get<DoctorSummary[]>('/api/doctor_credit_summary', { limit: 500 }, signal),
    ]);
    return { ledger: Array.isArray(ledger) ? ledger : [], doctors: Array.isArray(doctors) ? doctors : [] };
  }, []);

  const model = useMemo(() => {
    const ledger = data?.ledger ?? [];
    const doctors = data?.doctors ?? [];
    const byType = new Map<string, { count: number; amount: number }>();
    ledger.forEach((r) => {
      const cur = byType.get(r.transaction_type) ?? { count: 0, amount: 0 };
      cur.count += 1; cur.amount += Math.abs(Number(r.amount) || 0);
      byType.set(r.transaction_type, cur);
    });
    const days: { day: string; added: number; used: number }[] = [];
    for (let i = MONTHS - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
      days.push({ day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, added: 0, used: 0 });
    }
    const index = new Map(days.map((d, i) => [d.day, i]));
    ledger.forEach((r) => {
      const i = index.get(r.created_at.slice(0, 7));
      if (i === undefined) return;
      const k = kindOf(r.transaction_type);
      if (k === 'add') days[i].added += Math.abs(Number(r.amount) || 0);
      if (k === 'use') days[i].used += Math.abs(Number(r.amount) || 0);
    });
    const totals = {
      balance: doctors.reduce((s, d) => s + Number(d.current_balance || 0), 0),
      received: doctors.reduce((s, d) => s + Number(d.total_received || 0), 0),
      used: doctors.reduce((s, d) => s + Number(d.total_used || 0), 0),
      active: doctors.filter((d) => Number(d.total_used) > 0).length,
    };
    const top = [...doctors].sort((a, b) => Number(b.total_used) - Number(a.total_used)).slice(0, 10);
    return { byType: [...byType.entries()].sort((a, b) => b[1].amount - a[1].amount), days, totals, top };
  }, [data]);

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const maxDay = Math.max(1, ...model.days.map((d) => Math.max(d.added, d.used)));
  const maxType = Math.max(1, ...model.byType.map(([, v]) => v.amount));
  const maxTop = Math.max(1, ...model.top.map((d) => Number(d.total_used)));

  return (
    <>
      <PageHeader title={t('canal.title')} subtitle={t('canal.subtitle')} />
      <div className="stats-grid">
        <StatCard label={t('canal.balance')} value={formatNumber(model.totals.balance, lang)} icon={<Wallet size={20} />} tone="violet" />
        <StatCard label={t('hist.received')} value={formatNumber(model.totals.received, lang)} icon={<Coins size={20} />} tone="green" />
        <StatCard label={t('credits.consumed')} value={formatNumber(model.totals.used, lang)} icon={<Activity size={20} />} tone="amber" />
        <StatCard label={t('canal.activeDoctors')} value={formatNumber(model.totals.active, lang)} icon={<Users size={20} />} />
      </div>

      <Card>
        <div className="card-head"><h2>{t('canal.daily')}</h2></div>
        <div className="mini-chart" role="img" aria-label={t('canal.daily')}>
          {model.days.map((d) => (
            <div key={d.day} className="mini-col" title={`${d.day}: +${d.added} / -${d.used}`}>
              <div className="mini-bars">
                <span className="mini-bar add" style={{ height: `${(d.added / maxDay) * 100}%` }} />
                <span className="mini-bar use" style={{ height: `${(d.used / maxDay) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
        <div className="mini-legend muted small">
          <span><i className="dot add" /> {t('ledger.added')}</span>
          <span><i className="dot use" /> {t('ledger.used')}</span>
          <span>{t('canal.last30')}</span>
        </div>
      </Card>

      <Card padded={false}>
        <div className="card-head padded-head"><h2>{t('canal.byType')}</h2></div>
        {model.byType.length === 0 ? <EmptyState /> : (
          <Table>
            <thead><tr><th>{t('credits.type')}</th><th>{t('credits.amount')}</th><th>{t('canal.count')}</th></tr></thead>
            <tbody>
              {model.byType.map(([type, v]) => (
                <tr key={type}>
                  <td><span className="code">{t(`credits.type.${type}`, type)}</span></td>
                  <td><div className="bar-cell"><span>{formatNumber(v.amount, lang)}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(v.amount / maxType) * 100}%` }} /></div></div></td>
                  <td>{formatNumber(v.count, lang)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card padded={false}>
        <div className="card-head padded-head"><h2>{t('canal.top')}</h2></div>
        {model.top.length === 0 ? <EmptyState /> : (
          <Table>
            <thead><tr><th>{t('credits.doctor')}</th><th>{t('credits.consumed')}</th><th>{t('credits.balance')}</th></tr></thead>
            <tbody>
              {model.top.map((d) => (
                <tr key={d.id}>
                  <td className="user-name"><strong>{d.full_name}</strong></td>
                  <td><div className="bar-cell"><span>{formatNumber(d.total_used, lang)}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(Number(d.total_used) / maxTop) * 100}%` }} /></div></div></td>
                  <td>{formatNumber(d.current_balance, lang)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
