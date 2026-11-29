import { useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useAsync, useDebounced, useDocumentTitle } from '../lib/hooks';
import { formatDate, ltr } from '../lib/format';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, InlineError, PageHeader, Select, Spinner, Table, Tabs, useToast,
} from '../components/ui';

interface FoundUser {
  id: string; full_name: string; email: string; role: string; status: string;
  public_user_id: string | null; watermark_id: string | null; phone: string | null;
}
interface AdminCourse { id: string; title: string; status: string; doctor: { id: string; full_name: string } | null }
interface EnrollmentRow {
  id: string; student_id: string; enrolled_at: string; enrollment_method: string | null; status: string;
  visibility_level?: string;
  student: { id: string; full_name: string; email: string; profile_email?: string | null; watermark_id: string | null } | null;
}
type Tab = 'enroll' | 'view';

const call = <T,>(body: Record<string, unknown>) => api.post<T>('/admin/enrollment', body);

export default function EnrollmentManager() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const { notify } = useToast();
  useDocumentTitle(t('enr.title'));
  const [tab, setTab] = useState<Tab>('enroll');
  const [courseId, setCourseId] = useState('');
  const [query, setQuery] = useState('');
  const debounced = useDebounced(query.trim(), 350);
  const [results, setResults] = useState<FoundUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [visibility, setVisibility] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<EnrollmentRow | null>(null);

  const courses = useAsync(async () => {
    const res = await call<{ courses: AdminCourse[] }>({ action: 'courses' });
    return res.courses ?? [];
  }, []);

  const list = useAsync(async () => {
    if (!courseId) return [] as EnrollmentRow[];
    const res = await call<{ enrollments: EnrollmentRow[] }>({ action: 'enrollments', course_id: courseId });
    return res.enrollments ?? [];
  }, [courseId]);

  useEffect(() => {
    if (debounced.length < 2) { setResults([]); return; }
    let live = true;
    setSearching(true);
    call<{ users: FoundUser[] }>({ action: 'search', query: debounced })
      .then((res) => { if (live) { setResults(res.users ?? []); setFormError(null); } })
      .catch((e) => { if (live) setFormError(errorMessage(e)); })
      .finally(() => { if (live) setSearching(false); });
    return () => { live = false; };
  }, [debounced]);

  const enroll = async (person: FoundUser) => {
    if (!courseId) { setFormError(t('enr.pickCourse')); return; }
    setBusyId(person.id);
    setFormError(null);
    try {
      const res = await call<{ already_enrolled?: boolean }>({
        action: 'enroll', student_id: person.id, course_id: courseId,
        ...(user?.role === 'super_admin' ? { visibility_level: visibility } : {}),
      });
      notify(res.already_enrolled ? t('enr.already') : t('enr.done'));
      list.reload();
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusyId(removing.id);
    try {
      await call({ action: 'remove', enrollment_id: removing.id });
      notify(t('enr.removed'));
      setRemoving(null);
      list.reload();
    } catch (e) {
      notify(errorMessage(e), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const courseSelect = (
    <Select label={t('enr.course')} value={courseId} onChange={(e) => setCourseId(e.target.value)}>
      <option value="">{t('enr.pickCourse')}</option>
      {(courses.data ?? []).map((c) => (
        <option key={c.id} value={c.id}>{c.title}{c.doctor ? ` · ${c.doctor.full_name}` : ''}</option>
      ))}
    </Select>
  );

  if (courses.loading) return <Spinner label={t('common.loading')} />;
  if (courses.error) return <ErrorState message={courses.error} onRetry={courses.reload} />;

  return (
    <>
      <PageHeader title={t('enr.title')} subtitle={t('enr.subtitle')} />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[{ value: 'enroll', label: t('enr.tabEnroll') }, { value: 'view', label: t('enr.tabView') }]}
      />

      <Card>
        <div className="stack">
          {courseSelect}
          {tab === 'enroll' && user?.role === 'super_admin' && (
            <Select label={t('enr.visibility')} value={visibility} onChange={(e) => setVisibility(e.target.value)}>
              <option value="all">{t('enr.vis.all')}</option>
              <option value="admin_only">{t('enr.vis.admin_only')}</option>
              <option value="super_admin_only">{t('enr.vis.super_admin_only')}</option>
            </Select>
          )}
        </div>
      </Card>

      {tab === 'enroll' && (
        <Card padded={false}>
          <div className="toolbar toolbar-wrap">
            <input
              className="toolbar-search" type="search" value={query}
              placeholder={t('enr.search')} onChange={(e) => setQuery(e.target.value)}
            />
            {searching && <span className="muted small">{t('common.loading')}</span>}
          </div>
          <InlineError message={formError} />
          {debounced.length < 2 ? (
            <EmptyState title={t('enr.searchHint')} />
          ) : results.length === 0 && !searching ? (
            <EmptyState title={t('enr.noResults')} />
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>{t('enr.user')}</th><th>{t('enr.email')}</th><th>{t('enr.role')}</th><th>{t('enr.status')}</th><th />
                </tr>
              </thead>
              <tbody>
                {results.map((p) => (
                  <tr key={p.id}>
                    <td className="user-name"><strong>{p.full_name}</strong><div className="muted small mono">{p.public_user_id ?? ''}</div></td>
                    <td>{p.email ? ltr(p.email) : '-'}</td>
                    <td><Badge value={p.role} /></td>
                    <td><Badge value={p.status} /></td>
                    <td className="col-actions">
                      <Button
                        variant="primary" icon={<UserPlus size={16} />}
                        loading={busyId === p.id} disabled={!courseId || p.status === 'suspended'}
                        onClick={() => enroll(p)}
                      >{t('enr.enroll')}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === 'view' && (
        <Card padded={false}>
          {!courseId ? <EmptyState title={t('enr.pickCourse')} /> : list.loading ? <Spinner /> : list.error ? (
            <ErrorState message={list.error} onRetry={list.reload} />
          ) : (list.data ?? []).length === 0 ? <EmptyState title={t('enr.none')} /> : (
            <Table>
              <thead>
                <tr>
                  <th>{t('enr.user')}</th><th>{t('enr.email')}</th><th>{t('enr.status')}</th>
                  <th>{t('enr.method')}</th><th>{t('enr.when')}</th><th />
                </tr>
              </thead>
              <tbody>
                {(list.data ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="user-name"><strong>{row.student?.full_name ?? '-'}</strong></td>
                    <td>{ltr(row.student?.email || row.student?.profile_email || '-')}</td>
                    <td><Badge value={row.status} /></td>
                    <td>{row.enrollment_method ?? '-'}</td>
                    <td>{formatDate(row.enrolled_at, lang, true)}</td>
                    <td className="col-actions">
                      <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => setRemoving(row)}>{t('enr.remove')}</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title={t('enr.remove')}
        message={`${t('enr.removeConfirm')} ${removing?.student?.full_name ?? ''}`}
        confirmLabel={t('enr.remove')}
        busy={busyId === removing?.id}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </>
  );
}
