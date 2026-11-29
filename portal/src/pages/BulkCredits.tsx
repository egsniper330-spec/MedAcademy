import { useMemo, useState } from 'react';
import { MinusCircle, PlusCircle } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDebounced, useDocumentTitle } from '../lib/hooks';
import { formatNumber, ltr } from '../lib/format';
import type { DoctorSummary } from '../lib/credits';
import {
  Badge, Button, Card, EmptyState, ErrorState, Input, InlineError, Modal, PageHeader, Spinner, Table, useToast,
} from '../components/ui';

type Op = 'add' | 'remove';
interface Outcome { doctor_id: string; ok: boolean; error?: string }

export default function BulkCredits() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  useDocumentTitle(t('bulk.title'));
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim().toLowerCase(), 250);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [op, setOp] = useState<Op | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const { data, loading, error, reload } = useAsync(async (signal) => {
    const rows = await api.get<DoctorSummary[]>('/api/doctor_credit_summary', { limit: 500 }, signal);
    return Array.isArray(rows) ? rows : [];
  }, []);

  const list = useMemo(() => (data ?? []).filter((d) =>
    !q || d.full_name?.toLowerCase().includes(q) || d.email?.toLowerCase().includes(q)), [data, q]);
  const names = useMemo(() => new Map((data ?? []).map((d) => [d.id, d.full_name])), [data]);
  const allSelected = list.length > 0 && list.every((d) => selected.has(d.id));

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(list.map((d) => d.id)));

  const open = (kind: Op) => { setOp(kind); setAmount(''); setReason(''); setFormError(null); };

  const submit = async () => {
    const n = parseInt(amount, 10);
    if (!Number.isFinite(n) || n <= 0) { setFormError(t('bulk.badAmount')); return; }
    if (op === 'remove' && !reason.trim()) { setFormError(t('bulk.needReason')); return; }
    setBusy(true);
    setFormError(null);
    const ids = [...selected];
    try {
      let results: Outcome[] = [];
      if (op === 'add') {
        const res = await api.post<{ results?: { doctor_id: string; success?: boolean; error?: string }[] }>(
          '/credits/bulk-allocate', { doctor_ids: ids, amount: n },
        );
        results = (res.results ?? []).map((r) => ({ doctor_id: r.doctor_id, ok: Boolean(r.success), error: r.error }));
      } else {
        for (const id of ids) {
          try {
            await api.post('/credits/revoke', { doctor_id: id, amount: n, reason: reason.trim() });
            results.push({ doctor_id: id, ok: true });
          } catch (e) {
            results.push({ doctor_id: id, ok: false, error: errorMessage(e) });
          }
        }
      }
      setOutcomes(results);
      setOp(null);
      setSelected(new Set());
      notify(t('common.success'));
      reload();
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader
        title={t('bulk.title')}
        subtitle={t('bulk.subtitle')}
        actions={(
          <>
            <Button variant="primary" icon={<PlusCircle size={16} />} disabled={selected.size === 0} onClick={() => open('add')}>{t('bulk.add')}</Button>
            <Button variant="danger" icon={<MinusCircle size={16} />} disabled={selected.size === 0} onClick={() => open('remove')}>{t('bulk.remove')}</Button>
          </>
        )}
      />
      <Card padded={false}>
        <div className="toolbar toolbar-wrap">
          <input className="toolbar-search" type="search" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <span className="muted small">{formatNumber(selected.size, lang)} {t('bulk.selected')}</span>
        </div>
        {list.length === 0 ? <EmptyState /> : (
          <Table>
            <thead>
              <tr>
                <th className="check-cell"><input type="checkbox" aria-label={t('bulk.all')} checked={allSelected} onChange={toggleAll} /></th>
                <th>{t('credits.doctor')}</th><th>{t('enr.email')}</th><th>{t('credits.balance')}</th><th>{t('credits.consumed')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id}>
                  <td className="check-cell"><input type="checkbox" aria-label={d.full_name} checked={selected.has(d.id)} onChange={() => toggle(d.id)} /></td>
                  <td className="user-name"><strong>{d.full_name}</strong></td>
                  <td>{ltr(d.email ?? '')}</td>
                  <td>{formatNumber(d.current_balance, lang)}</td>
                  <td>{formatNumber(d.total_used, lang)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={op !== null}
        onClose={() => !busy && setOp(null)}
        title={op === 'remove' ? t('bulk.remove') : t('bulk.add')}
        footer={(
          <>
            <Button onClick={() => setOp(null)} disabled={busy}>{t('common.cancel')}</Button>
            <Button variant={op === 'remove' ? 'danger' : 'primary'} loading={busy} onClick={submit}>{t('common.confirm')}</Button>
          </>
        )}
      >
        <div className="stack">
          <p>{t('bulk.applyTo')} <strong>{formatNumber(selected.size, lang)}</strong> {t('bulk.doctors')}</p>
          <Input label={t('credits.amount')} type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          {op === 'remove' && <Input label={t('bulk.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />}
          <InlineError message={formError} />
        </div>
      </Modal>

      <Modal open={outcomes !== null} onClose={() => setOutcomes(null)} title={t('bulk.results')}
        footer={<Button variant="primary" onClick={() => setOutcomes(null)}>{t('common.close')}</Button>}>
        <div className="stack">
          {(outcomes ?? []).length === 0 && <p className="muted">{t('common.empty')}</p>}
          {(outcomes ?? []).map((o) => (
            <div key={o.doctor_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span>{names.get(o.doctor_id) ?? o.doctor_id.slice(0, 8)}</span>
              {o.ok ? <Badge tone="green">{t('common.success')}</Badge> : <Badge tone="red">{o.error ?? t('common.failed')}</Badge>}
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
}
