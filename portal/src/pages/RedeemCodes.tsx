import { useState } from 'react';
import { Archive, Ban, Copy, Plus } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDebounced, useDocumentTitle } from '../lib/hooks';
import { formatDate, formatNumber, ltr } from '../lib/format';
import type { DoctorSummary } from '../lib/credits';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, InlineError, Input, Modal, PageHeader, Select, Spinner, Table, useToast,
} from '../components/ui';

interface Code {
  id: string; code: string; credit_amount: number; status: string; created_at: string; expires_at: string | null;
  redeemed_at: string | null; assigned_doctor_name: string | null; redeemed_by_name: string | null;
}

export default function RedeemCodes() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  useDocumentTitle(t('rc.title'));
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 350);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ amount: '', quantity: '1', doctor: '', expires: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'revoke' | 'archive'; code: Code } | null>(null);

  const list = useAsync((signal) => api.get<{ redeem_codes: Code[] }>('/redeem-codes', { status, search: q, limit: 500 }, signal), [status, q]);
  const doctors = useAsync(async (signal) => {
    const rows = await api.get<DoctorSummary[]>('/api/doctor_credit_summary', { limit: 500 }, signal);
    return Array.isArray(rows) ? rows : [];
  }, []);

  const create = async () => {
    const amount = parseInt(form.amount, 10);
    const quantity = parseInt(form.quantity, 10);
    if (!Number.isFinite(amount) || amount <= 0) { setFormError(t('bulk.badAmount')); return; }
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 200) { setFormError(t('rc.badQty')); return; }
    setBusy(true);
    setFormError(null);
    try {
      const res = await api.post<{ redeem_codes: { code: string }[] }>('/redeem-codes', {
        credit_amount: amount, quantity,
        ...(form.doctor ? { assigned_doctor_id: form.doctor } : {}),
        ...(form.expires ? { expires_at: new Date(`${form.expires}T23:59:59`).toISOString() } : {}),
      });
      setCreated((res.redeem_codes ?? []).map((c) => c.code));
      setCreating(false);
      setForm({ amount: '', quantity: '1', doctor: '', expires: '' });
      list.reload();
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const act = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await api.post(`/redeem-codes/${confirm.code.id}/${confirm.kind}`, {});
      notify(t('common.success'));
      setConfirm(null);
      list.reload();
    } catch (e) {
      notify(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => notify(t('rc.copied'))).catch(() => undefined); };

  return (
    <>
      <PageHeader
        title={t('rc.title')}
        subtitle={t('rc.subtitle')}
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => { setFormError(null); setCreating(true); }}>{t('rc.create')}</Button>}
      />
      <Card padded={false}>
        <div className="toolbar toolbar-wrap">
          <input className="toolbar-search" type="search" placeholder={t('rc.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('enr.status')}>
            {['all', 'unused', 'redeemed', 'expired', 'revoked'].map((s) => <option key={s} value={s}>{t(`rc.status.${s}`)}</option>)}
          </select>
        </div>
        {list.loading ? <Spinner /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : (list.data?.redeem_codes ?? []).length === 0 ? <EmptyState /> : (
          <Table>
            <thead>
              <tr><th>{t('rc.code')}</th><th>{t('credits.amount')}</th><th>{t('enr.status')}</th><th>{t('rc.assigned')}</th><th>{t('rc.redeemedBy')}</th><th>{t('rc.expires')}</th><th>{t('rep.joined')}</th><th /></tr>
            </thead>
            <tbody>
              {(list.data?.redeem_codes ?? []).map((c) => (
                <tr key={c.id}>
                  <td className="user-name"><span className="code mono">{ltr(c.code)}</span></td>
                  <td>{formatNumber(c.credit_amount, lang)}</td>
                  <td><Badge tone={c.status === 'unused' ? 'green' : c.status === 'redeemed' ? 'blue' : 'slate'}>{t(`rc.status.${c.status}`, c.status)}</Badge></td>
                  <td>{c.assigned_doctor_name ?? '-'}</td>
                  <td>{c.redeemed_by_name ?? '-'}</td>
                  <td>{c.expires_at ? formatDate(c.expires_at, lang) : '-'}</td>
                  <td>{formatDate(c.created_at, lang)}</td>
                  <td className="col-actions">
                    {c.status === 'unused' && <Button variant="danger" icon={<Ban size={16} />} onClick={() => setConfirm({ kind: 'revoke', code: c })}>{t('rc.revoke')}</Button>}
                    {c.status === 'redeemed' && <Button icon={<Archive size={16} />} onClick={() => setConfirm({ kind: 'archive', code: c })}>{t('rc.archive')}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal
        open={creating}
        onClose={() => !busy && setCreating(false)}
        title={t('rc.create')}
        footer={(
          <>
            <Button onClick={() => setCreating(false)} disabled={busy}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={busy} onClick={create}>{t('common.confirm')}</Button>
          </>
        )}
      >
        <div className="stack">
          <Input label={t('rc.value')} type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Input label={t('rc.quantity')} type="number" min={1} max={200} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          <Select label={t('rc.assignTo')} value={form.doctor} onChange={(e) => setForm({ ...form, doctor: e.target.value })}>
            <option value="">{t('rc.anyDoctor')}</option>
            {(doctors.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
          </Select>
          <Input label={t('rc.expiresOn')} type="date" value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })} />
          <InlineError message={formError} />
        </div>
      </Modal>

      <Modal open={created !== null} onClose={() => setCreated(null)} title={t('rc.createdTitle')}
        footer={(
          <>
            <Button icon={<Copy size={16} />} onClick={() => copy((created ?? []).join('\n'))}>{t('rc.copyAll')}</Button>
            <Button variant="primary" onClick={() => setCreated(null)}>{t('common.close')}</Button>
          </>
        )}>
        <div className="stack">
          {(created ?? []).map((c) => <span key={c} className="code mono">{ltr(c)}</span>)}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.kind === 'archive' ? t('rc.archive') : t('rc.revoke')}
        message={`${confirm?.kind === 'archive' ? t('rc.archiveConfirm') : t('rc.revokeConfirm')} ${confirm?.code.code ?? ''}`}
        confirmLabel={confirm?.kind === 'archive' ? t('rc.archive') : t('rc.revoke')}
        busy={busy}
        onConfirm={act}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
