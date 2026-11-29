import { useMemo, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDebounced, useDocumentTitle } from '../lib/hooks';
import { formatDate, formatNumber, ltr } from '../lib/format';
import {
  Badge, Button, Card, Checkbox, ConfirmDialog, EmptyState, ErrorState, InlineError, Input, Modal, PageHeader, Select, Spinner, StatCard, Table, useToast,
} from '../components/ui';

interface Admin {
  id: string; full_name: string; email: string; role: string; status: string; created_at: string;
  is_super_admin: boolean; template: { id: string; name: string; slug: string } | null;
  permission_count: number; custom_override_count: number;
}
interface Template { id: string; name: string; description?: string; permissions: string[] }
interface Catalog { groups: { key: string; label: string; description?: string; permissions: { key: string; label: string; description?: string }[] }[] }

export default function Admins() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  useDocumentTitle(t('adm.title'));
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim().toLowerCase(), 250);
  const [status, setStatus] = useState('all');
  const { data, loading, error, reload } = useAsync(async (signal) => {
    const [list, templates, catalog] = await Promise.all([
      api.get<{ admins: Admin[]; catalog_total: number }>('/admin/admins', undefined, signal),
      api.get<{ templates: Template[] }>('/admin/permission-templates', undefined, signal),
      api.get<Catalog>('/admin/permissions/catalog', undefined, signal),
    ]);
    return { admins: list.admins ?? [], total: list.catalog_total ?? 0, templates: templates.templates ?? [], catalog };
  }, []);

  // create
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', template: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // status change
  const [toggle, setToggle] = useState<Admin | null>(null);
  // permissions editor
  const [editing, setEditing] = useState<Admin | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editTemplate, setEditTemplate] = useState('');
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);

  const rows = useMemo(() => (data?.admins ?? []).filter((a) =>
    (status === 'all' || a.status === status) &&
    (!q || a.full_name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q))), [data, status, q]);

  const openCreate = () => { setForm({ name: '', email: '', password: '', template: data?.templates[0]?.id ?? '' }); setFormError(null); setCreating(true); };
  const create = async () => {
    if (!form.name.trim()) return setFormError(t('adm.needName'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setFormError(t('imp.badEmail'));
    if (form.password.length < 8) return setFormError(t('imp.passwordHint'));
    setBusy(true); setFormError(null);
    try {
      await api.post('/admin/admins', { full_name: form.name.trim(), email: form.email.trim(), password: form.password, ...(form.template ? { template_id: form.template } : {}) });
      setCreating(false); notify(t('adm.created'), 'success'); reload();
    } catch (e) { setFormError(errorMessage(e)); } finally { setBusy(false); }
  };

  const changeStatus = async () => {
    if (!toggle) return;
    setBusy(true);
    try {
      await api.patch(`/admin/admins/${toggle.id}`, { status: toggle.status === 'active' ? 'suspended' : 'active' });
      notify(t('adm.updated'), 'success'); setToggle(null); reload();
    } catch (e) { notify(errorMessage(e), 'error'); setToggle(null); } finally { setBusy(false); }
  };

  const openEdit = async (a: Admin) => {
    setEditing(a); setEditError(null); setLoadingPerms(true); setEditTemplate(a.template?.id ?? '');
    try {
      const r = await api.get<{ permissions: string[] }>(`/admin/admins/${a.id}/permissions`);
      setSelected(new Set(r.permissions ?? []));
    } catch (e) { setEditError(errorMessage(e)); } finally { setLoadingPerms(false); }
  };
  const pickTemplate = (id: string) => {
    setEditTemplate(id);
    const tpl = data?.templates.find((x) => x.id === id);
    if (tpl) setSelected(new Set(tpl.permissions));
  };
  const toggleKey = (key: string, on: boolean) => {
    const next = new Set(selected); if (on) next.add(key); else next.delete(key); setSelected(next);
  };
  const save = async () => {
    if (!editing) return;
    setConfirmSave(false); setBusy(true); setEditError(null);
    try {
      await api.put(`/admin/admins/${editing.id}/permissions`, { permissions: [...selected], ...(editTemplate ? { template_id: editTemplate } : {}) });
      notify(t('adm.updated'), 'success'); setEditing(null); reload();
    } catch (e) { setEditError(errorMessage(e)); } finally { setBusy(false); }
  };

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const all = data?.admins ?? [];

  return (
    <>
      <PageHeader title={t('adm.title')} subtitle={t('adm.subtitle')} actions={<Button variant="primary" icon={<Plus size={16} />} onClick={openCreate}>{t('adm.create')}</Button>} />
      <div className="stats-grid">
        <StatCard label={t('adm.total')} value={formatNumber(all.length, lang)} icon={<ShieldCheck size={20} />} />
        <StatCard label={t('adm.active')} value={formatNumber(all.filter((a) => a.status === 'active').length, lang)} icon={<UserCheck size={20} />} tone="green" />
        <StatCard label={t('adm.suspended')} value={formatNumber(all.filter((a) => a.status !== 'active').length, lang)} icon={<UserX size={20} />} tone="red" />
        <StatCard label={t('adm.catalog')} value={formatNumber(data?.total ?? 0, lang)} icon={<KeyRound size={20} />} tone="violet" />
      </div>
      <Card padded={false}>
        <div className="toolbar padded-head">
          <Input placeholder={t('adm.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('enr.status')}>
            <option value="all">{t('common.all')}</option>
            <option value="active">{t('adm.active')}</option>
            <option value="suspended">{t('adm.suspended')}</option>
          </Select>
        </div>
        {rows.length === 0 ? <EmptyState /> : (
          <Table>
            <thead><tr><th>{t('adm.admin')}</th><th>{t('adm.role')}</th><th>{t('adm.perms')}</th><th>{t('enr.status')}</th><th>{t('adm.since')}</th><th /></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="user-name"><strong>{a.full_name}</strong><div className="muted small">{ltr(a.email)}</div></td>
                  <td>{a.is_super_admin ? <Badge tone="violet">{t('common.superAdmin')}</Badge> : <Badge>{a.template?.name ?? t('adm.custom')}</Badge>}</td>
                  <td>{formatNumber(a.permission_count, lang)}{a.custom_override_count > 0 && <span className="muted small"> (+{formatNumber(a.custom_override_count, lang)} {t('adm.overrides')})</span>}</td>
                  <td><Badge tone={a.status === 'active' ? 'green' : 'red'}>{a.status === 'active' ? t('adm.active') : t('adm.suspended')}</Badge></td>
                  <td>{formatDate(a.created_at, lang)}</td>
                  <td>
                    {a.is_super_admin ? <span className="muted small">{t('adm.protected')}</span> : (
                      <div className="row-actions">
                        <Button onClick={() => openEdit(a)} icon={<KeyRound size={14} />}>{t('adm.editPerms')}</Button>
                        <Button variant={a.status === 'active' ? 'danger' : 'secondary'} onClick={() => setToggle(a)}>{a.status === 'active' ? t('adm.suspend') : t('adm.activate')}</Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Modal open={creating} onClose={() => !busy && setCreating(false)} title={t('adm.create')}
        footer={<><Button onClick={() => setCreating(false)} disabled={busy}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={create}>{t('common.confirm')}</Button></>}>
        <div className="stack">
          <Input label={t('adm.name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label={t('enr.email')} type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label={t('adm.password')} type="text" autoComplete="off" dir="ltr" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} hint={t('imp.passwordHint')} />
          <Select label={t('adm.template')} value={form.template} onChange={(e) => setForm({ ...form, template: e.target.value })}>
            {(data?.templates ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
          <InlineError message={formError} />
        </div>
      </Modal>

      <Modal wide open={editing !== null} onClose={() => !busy && setEditing(null)} title={`${t('adm.editPerms')}: ${editing?.full_name ?? ''}`}
        footer={<><Button onClick={() => setEditing(null)} disabled={busy}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} disabled={loadingPerms} onClick={() => setConfirmSave(true)}>{t('common.save')}</Button></>}>
        {loadingPerms ? <Spinner label={t('common.loading')} /> : (
          <div className="stack">
            <Select label={t('adm.template')} value={editTemplate} onChange={(e) => pickTemplate(e.target.value)} hint={t('adm.templateHint')}>
              <option value="">{t('adm.custom')}</option>
              {(data?.templates ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
            <p className="muted small">{formatNumber(selected.size, lang)} / {formatNumber(data?.total ?? 0, lang)}</p>
            {(data?.catalog.groups ?? []).map((g) => (
              <div key={g.key} className="perm-group">
                <h3>{g.label}</h3>
                <div className="perm-grid">
                  {g.permissions.map((p) => (
                    <Checkbox key={p.key} label={p.label} checked={selected.has(p.key)} onChange={(on) => toggleKey(p.key, on)} />
                  ))}
                </div>
              </div>
            ))}
            <InlineError message={editError} />
          </div>
        )}
      </Modal>

      <ConfirmDialog open={confirmSave} tone="primary" title={t('adm.confirmSave')} message={`${editing?.full_name ?? ''}: ${selected.size}`} confirmLabel={t('common.save')} onConfirm={save} onCancel={() => setConfirmSave(false)} />
      <ConfirmDialog open={toggle !== null} busy={busy} tone={toggle?.status === 'active' ? 'danger' : 'primary'}
        title={toggle?.status === 'active' ? t('adm.suspend') : t('adm.activate')} message={`${toggle?.full_name ?? ''} (${toggle?.email ?? ''})`}
        confirmLabel={toggle?.status === 'active' ? t('adm.suspend') : t('adm.activate')} onConfirm={changeStatus} onCancel={() => setToggle(null)} />
    </>
  );
}
