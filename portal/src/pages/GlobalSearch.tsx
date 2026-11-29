import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { ltr } from '../lib/format';
import { useDebounced, useDocumentTitle } from '../lib/hooks';
import { Badge, Card, EmptyState, InlineError, PageHeader, Table } from '../components/ui';

interface FoundUser {
  id: string; full_name: string; email: string | null; role: string; status: string;
  public_user_id: string | null; phone: string | null;
}
interface AdminCourse { id: string; title: string; status: string; doctor: { id: string; full_name: string } | null }

export default function GlobalSearch() {
  const { t } = useI18n();
  useDocumentTitle(t('gs.title'));
  const [query, setQuery] = useState('');
  const q = useDebounced(query.trim(), 350);
  const [users, setUsers] = useState<FoundUser[]>([]);
  const [courses, setCourses] = useState<AdminCourse[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (q.length < 2) { setUsers([]); setCourses([]); return; }
    let live = true;
    setBusy(true);
    Promise.all([
      api.post<{ users: FoundUser[] }>('/admin/enrollment', { action: 'search', query: q }),
      api.post<{ courses: AdminCourse[] }>('/admin/enrollment', { action: 'courses' }),
    ])
      .then(([u, c]) => {
        if (!live) return;
        const needle = q.toLowerCase();
        setUsers(u.users ?? []);
        setCourses((c.courses ?? []).filter((x) => x.title.toLowerCase().includes(needle) || x.doctor?.full_name.toLowerCase().includes(needle)));
        setErr(null);
      })
      .catch((e) => { if (live) setErr(errorMessage(e)); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [q]);

  return (
    <>
      <PageHeader title={t('gs.title')} subtitle={t('gs.subtitle')} />
      <Card padded={false}>
        <div className="toolbar toolbar-wrap">
          <input className="toolbar-search" type="search" autoFocus value={query} placeholder={t('gs.placeholder')} onChange={(e) => setQuery(e.target.value)} />
          {busy && <span className="muted small">{t('common.loading')}</span>}
        </div>
        <InlineError message={err} />
      </Card>
      {q.length < 2 ? (
        <Card><EmptyState title={t('enr.searchHint')} /></Card>
      ) : (
        <>
          <Card padded={false}>
            <div className="card-head padded-head"><h2>{t('gs.users')}</h2></div>
            {users.length === 0 && !busy ? <EmptyState title={t('enr.noResults')} /> : (
              <Table>
                <thead><tr><th>{t('enr.user')}</th><th>{t('enr.email')}</th><th>{t('enr.role')}</th><th>{t('enr.status')}</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="user-name"><strong>{u.full_name}</strong><div className="muted small mono">{u.public_user_id ?? ''}</div></td>
                      <td>{u.email ? ltr(u.email) : '-'}</td>
                      <td><Badge value={u.role} /></td>
                      <td><Badge value={u.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card padded={false}>
            <div className="card-head padded-head"><h2>{t('gs.courses')}</h2></div>
            {courses.length === 0 && !busy ? <EmptyState title={t('enr.noResults')} /> : (
              <Table>
                <thead><tr><th>{t('enr.course')}</th><th>{t('credits.doctor')}</th><th>{t('enr.status')}</th><th /></tr></thead>
                <tbody>
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className="user-name"><strong>{c.title}</strong></td>
                      <td>{c.doctor?.full_name ?? '-'}</td>
                      <td><Badge value={c.status} /></td>
                      <td className="col-actions"><Link className="btn btn-secondary" to={`/courses/${c.id}`}>{t('gs.open')}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </>
      )}
    </>
  );
}
