import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { api, errorMessage } from '../lib/api';
import { parseCsvRows } from '../lib/csvRows';
import { useI18n } from '../lib/i18n';
import { useDocumentTitle } from '../lib/hooks';
import { downloadCsv, formatNumber, ltr } from '../lib/format';
import { Badge, Button, Card, ConfirmDialog, EmptyState, InlineError, Input, PageHeader, Table, useToast } from '../components/ui';

interface Row { line: number; name: string; email: string; phone: string; problem: string | null }
interface Result { line: number; name: string; ok: boolean; error?: string }

const MAX_ROWS = 500;
const pick = (rec: Record<string, string>, keys: string[]) => {
  for (const k of keys) { const v = rec[k]; if (v !== undefined) return v.trim(); }
  return '';
};

export default function BulkImport() {
  const { t, lang } = useI18n();
  const { notify } = useToast();
  useDocumentTitle(t('imp.title'));
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<Result[] | null>(null);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setResults(null);
    setFileError(null);
    if (!file) return;
    if (file.size > 1024 * 1024) { setFileError(t('imp.tooBig')); return; }
    const parsed = parseCsvRows(await file.text());
    const norm = parsed.rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.toLowerCase().replace(/\s+/g, '_'), v])));
    if (parsed.headers.length === 0 || norm.length === 0) { setFileError(t('imp.empty')); setRows([]); return; }
    if (norm.length > MAX_ROWS) { setFileError(`${t('imp.tooMany')} ${MAX_ROWS}`); setRows([]); return; }
    const seen = new Set<string>();
    const out: Row[] = norm.map((rec, i) => {
      const name = pick(rec, ['name', 'full_name']);
      const email = pick(rec, ['email']);
      const phone = pick(rec, ['phone', 'phone_number']);
      let problem: string | null = null;
      if (!name) problem = t('imp.needName');
      else if (!email && !phone) problem = t('imp.needContact');
      else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problem = t('imp.badEmail');
      else {
        const key = (email || phone).toLowerCase();
        if (seen.has(key)) problem = t('imp.duplicate');
        seen.add(key);
      }
      return { line: i + 2, name, email, phone, problem };
    });
    setFileName(file.name);
    setRows(out);
  };

  const valid = useMemo(() => rows.filter((r) => !r.problem), [rows]);
  const passwordOk = password.length >= 8;

  const run = async () => {
    setConfirmOpen(false);
    setRunning(true);
    setProgress(0);
    const out: Result[] = [];
    for (let i = 0; i < valid.length; i++) {
      const r = valid[i];
      try {
        await api.post('/student-operations', {
          mode: 'create_only', full_name: r.name, password,
          ...(r.email ? { email: r.email } : {}), ...(r.phone ? { phone: r.phone } : {}),
        });
        out.push({ line: r.line, name: r.name, ok: true });
      } catch (e) {
        out.push({ line: r.line, name: r.name, ok: false, error: errorMessage(e) });
      }
      setProgress(Math.round(((i + 1) / valid.length) * 100));
    }
    setResults(out);
    setRunning(false);
    setRows([]);
    notify(`${out.filter((x) => x.ok).length} / ${out.length}`);
  };

  return (
    <>
      <PageHeader title={t('imp.title')} subtitle={t('imp.subtitle')} />
      <Card>
        <div className="stack">
          <p className="muted">{t('imp.format')}</p>
          <div>
            <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" hidden onChange={onFile} />
            <Button icon={<Upload size={16} />} onClick={() => fileRef.current?.click()} disabled={running}>{t('imp.choose')}</Button>
            {fileName && <span className="muted small"> {fileName}</span>}
          </div>
          <Input label={t('imp.password')} type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} hint={t('imp.passwordHint')} />
          <InlineError message={fileError} />
        </div>
      </Card>

      {rows.length > 0 && (
        <Card padded={false}>
          <div className="card-head padded-head">
            <h2>{t('imp.preview')} ({formatNumber(valid.length, lang)} / {formatNumber(rows.length, lang)})</h2>
            <Button variant="primary" disabled={valid.length === 0 || !passwordOk || running} loading={running} onClick={() => setConfirmOpen(true)}>
              {t('imp.start')}
            </Button>
          </div>
          {!passwordOk && <p className="muted small padded-head">{t('imp.passwordHint')}</p>}
          <Table>
            <thead><tr><th>#</th><th>{t('enr.user')}</th><th>{t('enr.email')}</th><th>{t('imp.phone')}</th><th>{t('enr.status')}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.line}>
                  <td>{formatNumber(r.line, lang)}</td>
                  <td className="user-name"><strong>{r.name || '-'}</strong></td>
                  <td>{r.email ? ltr(r.email) : '-'}</td>
                  <td>{r.phone ? ltr(r.phone) : '-'}</td>
                  <td>{r.problem ? <Badge tone="red">{r.problem}</Badge> : <Badge tone="green">{t('imp.ok')}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      {running && <Card><p>{t('imp.running')} {formatNumber(progress, lang)}%</p></Card>}

      {results && (
        <Card padded={false}>
          <div className="card-head padded-head">
            <h2>{t('imp.results')}: {formatNumber(results.filter((x) => x.ok).length, lang)} / {formatNumber(results.length, lang)}</h2>
            <Button icon={<Download size={16} />} onClick={() => downloadCsv('import-report.csv', results.map((x) => ({ line: x.line, name: x.name, result: x.ok ? 'created' : 'failed', error: x.error ?? '' })))}>{t('common.export')}</Button>
          </div>
          {results.length === 0 ? <EmptyState /> : (
            <Table>
              <thead><tr><th>#</th><th>{t('enr.user')}</th><th>{t('enr.status')}</th></tr></thead>
              <tbody>
                {results.map((x) => (
                  <tr key={x.line}>
                    <td>{formatNumber(x.line, lang)}</td>
                    <td className="user-name"><strong>{x.name}</strong></td>
                    <td>{x.ok ? <Badge tone="green">{t('imp.created')}</Badge> : <Badge tone="red">{x.error ?? t('common.failed')}</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={confirmOpen}
        tone="primary"
        title={t('imp.start')}
        message={`${t('imp.confirm1')} ${valid.length} ${t('imp.confirm2')}`}
        confirmLabel={t('imp.start')}
        onConfirm={run}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}
