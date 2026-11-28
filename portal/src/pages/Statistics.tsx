import { useMemo } from 'react';
import { BookOpen, GraduationCap, TrendingUp, UserCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useAsync, useDocumentTitle } from '../lib/hooks';
import { formatDate, formatNumber } from '../lib/format';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Spinner, StatCard, Table } from '../components/ui';

interface Course { id: string; title: string; status: string }
interface Enrollment {
  id: string;
  status?: string | null;
  enrolled_at: string;
  progress_percent?: number | null;
  student?: { full_name?: string };
  course?: { id?: string; title?: string };
}

interface Row {
  key: string;
  title: string;
  status: string;
  total: number;
  active: number;
  suspended: number;
  progress: number;
  last: string | null;
}

/**
 * Doctor course statistics. The backend analytics routes are admin-only, so this page derives the
 * numbers from the doctor's own courses and enrollments (both already scoped to the signed-in doctor).
 */
export default function Statistics() {
  const { t, lang } = useI18n();
  useDocumentTitle(t('stats.title'));

  const { data, loading, error, reload } = useAsync(async (signal) => {
    const [courses, students] = await Promise.all([
      api.get<{ courses: Course[] }>('/courses', { archived_at: 'is.null' }, signal),
      api.get<Enrollment[]>('/doctors/students', undefined, signal),
    ]);
    return { courses: courses.courses ?? [], students: Array.isArray(students) ? students : [] };
  }, []);

  const model = useMemo(() => {
    const courses = data?.courses ?? [];
    const students = data?.students ?? [];
    const rows: Row[] = courses.map((course) => {
      const mine = students.filter((e) => e.course?.id === course.id || (!e.course?.id && e.course?.title === course.title));
      const progress = mine.length ? mine.reduce((sum, e) => sum + (e.progress_percent ?? 0), 0) / mine.length : 0;
      const last = mine.map((e) => e.enrolled_at).filter(Boolean).sort().pop() ?? null;
      return {
        key: course.id,
        title: course.title,
        status: course.status,
        total: mine.length,
        active: mine.filter((e) => e.status !== 'suspended').length,
        suspended: mine.filter((e) => e.status === 'suspended').length,
        progress,
        last,
      };
    }).sort((a, b) => b.total - a.total);
    const total = students.length;
    const active = students.filter((e) => e.status !== 'suspended').length;
    const avg = total ? students.reduce((sum, e) => sum + (e.progress_percent ?? 0), 0) / total : 0;
    return { rows, total, active, avg, courses: courses.length };
  }, [data]);

  if (loading) return <Spinner label={t('common.loading')} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  const max = Math.max(1, ...model.rows.map((r) => r.total));

  return (
    <>
      <PageHeader title={t('stats.title')} subtitle={t('stats.subtitle')} />
      <div className="stats-grid">
        <StatCard label={t('stats.courses')} value={formatNumber(model.courses, lang)} icon={<BookOpen size={20} />} />
        <StatCard label={t('stats.enrollments')} value={formatNumber(model.total, lang)} icon={<GraduationCap size={20} />} tone="green" />
        <StatCard label={t('stats.active')} value={formatNumber(model.active, lang)} icon={<UserCheck size={20} />} tone="violet" />
        <StatCard label={t('stats.progress')} value={`${formatNumber(Math.round(model.avg), lang)}%`} icon={<TrendingUp size={20} />} tone="amber" />
      </div>

      <Card padded={false}>
        <div className="card-head padded-head"><h2>{t('stats.perCourse')}</h2></div>
        {model.rows.length === 0 ? <EmptyState title={t('courses.empty')} /> : (
          <Table>
            <thead>
              <tr>
                <th>{t('stats.course')}</th>
                <th>{t('common.status')}</th>
                <th>{t('stats.enrollments')}</th>
                <th>{t('stats.active')}</th>
                <th>{t('stats.suspended')}</th>
                <th>{t('stats.progress')}</th>
                <th>{t('stats.last')}</th>
              </tr>
            </thead>
            <tbody>
              {model.rows.map((row) => (
                <tr key={row.key}>
                  <td><strong>{row.title}</strong></td>
                  <td><Badge value={row.status} /></td>
                  <td>
                    <div className="bar-cell">
                      <span>{formatNumber(row.total, lang)}</span>
                      <div className="bar-track"><div className="bar-fill" style={{ width: `${(row.total / max) * 100}%` }} /></div>
                    </div>
                  </td>
                  <td>{formatNumber(row.active, lang)}</td>
                  <td>{formatNumber(row.suspended, lang)}</td>
                  <td>{formatNumber(Math.round(row.progress), lang)}%</td>
                  <td>{row.last ? formatDate(row.last, lang) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
