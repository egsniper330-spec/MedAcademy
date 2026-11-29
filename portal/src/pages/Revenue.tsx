import { useMemo } from 'react';
import { CalendarDays, CircleDollarSign, TrendingUp, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatNumber, ltr } from '../lib/format';
import type { LedgerRow } from '../lib/credits';
import { Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard, Table } from '../components/ui';

/** Same rule as the app: credits granted by staff or allocated count as revenue at the credit price. */
const REVENUE_TYPES = ['grant_admin', 'grant_super_admin', 'allocation'];
const DEFAULT_PRICE = { amount: 10, currency: 'EGP' };
const MONTHS = 12;

interface Group { key: string; name: string; revenue: number }

export default function Revenue() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('rev.title'));
  const { data, loading, error, reload } = useAsync(async (signal) => {
    const [ledger, cfg] = await Promise.all([
      api.get<LedgerRow[]>('/api/credit_ledger_view', { order: 'created_at.desc', limit: 5000 }, signal),
      api.get<{ key: string; value: { amount?: number; currency?: string } }[]>('/api/system_config', { key: 'eq.credit_price' }, signal).catch(() => []),
    ]);
    const v = Array.isArray(cfg) ? cfg[0]?.value : undefined;
    const price = v && Number(v.amount) > 0 ? { amount: Number(v.amount), currency: v.currency || 'EGP' } : null;
    return { ledger: Array.isArray(ledger) ? ledger : [], price };
  }, []);

  const price = data?.price ?? DEFAULT_PRICE;
  const model = useMemo(() => {
    const rows = (data?.ledger ?? []).filter((r) => REVENUE_TYPES.includes(r.transaction_type));
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const month = today.slice(0, 7);
    const year = today.slice(0, 4);
    const val = (r: LedgerRow) => (Number(r.amount) || 0) * price.amount;
    const sum = (list: LedgerRow[]) => list.reduce((s, r) => s + val(r), 0);
    const group = (keyOf: (r: LedgerRow) => string | null, nameOf: (r: LedgerRow) => string | null) => {
      const m = new Map<string, Group>();
      rows.forEach((r) => {
        const k = keyOf(r);
        if (!k) return;
        const g = m.get(k) ?? { key: k, name: nameOf(r) || k, revenue: 0 };
        g.revenue += val(r);
        m.set(k, g);
      });
      return [...m.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    };
    const months: { key: string; value: number }[] = [];
    for (let i = MONTHS - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i);
      months.push({ key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, value: 0 });
    }
    const idx = new Map(months.map((m, i) => [m.key, i]));
    rows.forEach((r) => { const i = idx.get(r.created_at.slice(0, 7)); if (i !== undefined) months[i].value += val(r); });
    return {
      total: sum(rows),
      today: sum(rows.filter((r) => r.created_at.startsWith(today))),
      month: sum(rows.filter((r) => r.created_at.startsWith(month))),
      year: sum(rows.filter((r) => r.created_at.startsWith(year))),
      count: rows.length,
      months,
      doctors: group((r) => r.doctor_id, (r) => r.doctor_name),
      admins: group((r) => r.performed_by_name, (r) => r.performed_by_name),
      courses: group((r) => r.course_title, (r) => r.course_title),
    };
  }, [data, price.amount]);

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const money = (n: number) => ltr(`${formatNumber(Math.round(n * 100) / 100, lang)} ${price.currency}`);
  const maxMonth = Math.max(1, ...model.months.map((m) => m.value));

  const table = (title: string, head: string, list: Group[]) => {
    const max = Math.max(1, ...list.map((g) => g.revenue));
    return (
      <Card padded={false}>
        <div className="card-head padded-head"><h2>{title}</h2></div>
        {list.length === 0 ? <EmptyState /> : (
          <Table>
            <thead><tr><th>{head}</th><th>{t('rev.revenue')}</th></tr></thead>
            <tbody>
              {list.map((g) => (
                <tr key={g.key}>
                  <td className="user-name"><strong>{g.name}</strong></td>
                  <td><div className="bar-cell"><span>{money(g.revenue)}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${(g.revenue / max) * 100}%` }} /></div></div></td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    );
  };

  return (
    <>
      <PageHeader title={t('rev.title')} subtitle={`${t('rev.price')}: ${ltr(`${formatNumber(price.amount, lang)} ${price.currency}`)}${data?.price ? '' : ` (${t('rev.defaultPrice')})`}`} />
      <div className="stats-grid">
        <StatCard label={t('rev.total')} value={money(model.total)} hint={`${formatNumber(model.count, lang)} ${t('rev.grants')}`} icon={<CircleDollarSign size={20} />} tone="green" />
        <StatCard label={t('rev.today')} value={money(model.today)} icon={<Wallet size={20} />} />
        <StatCard label={t('rev.month')} value={money(model.month)} icon={<CalendarDays size={20} />} tone="violet" />
        <StatCard label={t('rev.year')} value={money(model.year)} icon={<TrendingUp size={20} />} tone="amber" />
      </div>
      <Card>
        <div className="card-head"><h2>{t('rev.monthly')}</h2></div>
        <div className="mini-chart" role="img" aria-label={t('rev.monthly')}>
          {model.months.map((m) => (
            <div key={m.key} className="mini-col" title={`${m.key}: ${money(m.value)}`}>
              <div className="mini-bars"><span className="mini-bar add" style={{ height: `${(m.value / maxMonth) * 100}%` }} /></div>
            </div>
          ))}
        </div>
        <div className="mini-legend muted small"><span>{ltr(`${model.months[0].key} → ${model.months[model.months.length - 1].key}`)}</span></div>
      </Card>
      {table(t('rev.topDoctors'), t('credits.doctor'), model.doctors)}
      {table(t('rev.topAdmins'), t('rev.admin'), model.admins)}
      {table(t('rev.topCourses'), t('rev.course'), model.courses)}
    </>
  );
}
