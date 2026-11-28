import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download } from 'lucide-react';
import { errorMessage } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, InlineError, Input, Spinner } from './ui';

/** Authenticator-app setup: scan the QR (or type the key), confirm one code, save the recovery codes. */
export function MfaEnroll({
  start, confirm, onDone, doneLabel,
}: {
  start: () => Promise<{ secret: string; otpauth_uri: string }>;
  confirm: (code: string) => Promise<{ recovery_codes: string[] }>;
  onDone: () => void;
  doneLabel: string;
}) {
  const { t } = useI18n();
  const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await start();
        if (cancelled) return;
        setSetup(s);
        setQr(await QRCode.toDataURL(s.otpauth_uri, { margin: 1, width: 220 }));
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => { cancelled = true; };
    // start is created per mount by the caller; run once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await confirm(code.replace(/\s+/g, ''));
      setCodes(r.recovery_codes);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (!codes) return;
    const blob = new Blob([`MedAcademy recovery codes\n\n${codes.join('\n')}\n`], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'medacademy-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (codes) {
    return (
      <div className="stack">
        <h3>{t('mfa.recoveryTitle')}</h3>
        <p className="muted small">{t('mfa.recoveryHint')}</p>
        <pre className="mfa-codes" dir="ltr">{codes.join('\n')}</pre>
        <div className="row-actions">
          <Button icon={<Copy size={15} />} onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>{t('mfa.copy')}</Button>
          <Button icon={<Download size={15} />} onClick={download}>{t('mfa.download')}</Button>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>{t('mfa.saved')}</span>
        </label>
        <Button variant="primary" disabled={!saved} onClick={onDone}>{doneLabel}</Button>
      </div>
    );
  }

  if (!setup) return error ? <InlineError message={error} /> : <Spinner />;

  return (
    <div className="stack">
      <p className="muted small">{t('mfa.scanHint')}</p>
      {qr && <img src={qr} alt="QR" width={220} height={220} style={{ alignSelf: 'center', background: '#fff', borderRadius: 12, padding: 6 }} />}
      <p className="muted small">{t('mfa.manualKey')}</p>
      <code dir="ltr" className="mfa-key">{setup.secret}</code>
      <Input
        label={t('mfa.code')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        dir="ltr"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        placeholder="123456"
      />
      <InlineError message={error} />
      <Button variant="primary" loading={busy} disabled={code.replace(/\s+/g, '').length !== 6} onClick={() => void submit()}>{t('mfa.confirm')}</Button>
    </div>
  );
}
