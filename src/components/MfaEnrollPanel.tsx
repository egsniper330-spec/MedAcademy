import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, Share } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'qrcode';
import { NeuButton } from '@/components/NeuButton';
import { NeuInputRow } from '@/components/NeuInputRow';
import { useLayout, mutedTextStyle } from '@/lib/neu';

type Start = () => Promise<{ data: { secret: string; otpauth_uri: string } | null; error: { message: string } | null }>;
type Confirm = (code: string) => Promise<{ data: { recovery_codes: string[] } | null; error: { message: string } | null }>;

function QrView({ uri, size }: { uri: string; size: number }) {
  const m = useMemo(() => {
    try { return QRCode.create(uri, { errorCorrectionLevel: 'M' }).modules; } catch { return null; }
  }, [uri]);
  if (!m) return null;
  const n = m.size;
  const cell = size / (n + 2);
  const rects = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m.get(y, x)) rects.push(<Rect key={`${x}-${y}`} x={(x + 1) * cell} y={(y + 1) * cell} width={cell + 0.4} height={cell + 0.4} fill="#000" />);
  }
  return <Svg width={size} height={size}><Rect width={size} height={size} fill="#fff" />{rects}</Svg>;
}

/** Shared enroll flow: QR + manual key, one code to confirm, then 10 recovery codes. Text is bilingual-safe (English/Arabic via `ar`). */
export function MfaEnrollPanel({ c, start, confirm, onDone, ar }: {
  c: any; start: Start; confirm: Confirm; onDone: () => void; ar?: boolean;
}) {
  const layout = useLayout();
  const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const L = ar ? {
    scan: 'امسح الكود بتطبيق المصادقة (Google Authenticator أو Authy)، أو اكتب المفتاح يدوياً:',
    code: 'الكود المكوّن من 6 أرقام', confirm: 'تأكيد', recTitle: 'أكواد الاسترجاع',
    recHint: 'احفظها في مكان آمن. كل كود يُستخدم مرة واحدة لو فقدت هاتفك. لن تظهر مرة أخرى.',
    copy: 'نسخ', saved: 'حفظت الأكواد', done: 'تم', loading: 'جارٍ التحضير...',
  } : {
    scan: 'Scan this with your authenticator app (Google Authenticator, Authy), or type the key by hand:',
    code: '6-digit code', confirm: 'Confirm', recTitle: 'Recovery codes',
    recHint: 'Save these somewhere safe. Each works once if you lose your phone. They are not shown again.',
    copy: 'Copy', saved: 'I saved the codes', done: 'Done', loading: 'Preparing...',
  };

  useEffect(() => {
    let alive = true;
    start().then((r) => { if (!alive) return; if (r.error) setErr(r.error.message); else setSetup(r.data); });
    return () => { alive = false; };
  }, [start]);

  async function submit() {
    setBusy(true); setErr('');
    const r = await confirm(code.replace(/\s+/g, ''));
    setBusy(false);
    if (r.error) { setErr(r.error.message); return; }
    setCodes(r.data?.recovery_codes ?? []);
  }

  const muted = { ...mutedTextStyle(c, 0.6), fontSize: layout.captionSize, lineHeight: layout.captionSize * 1.5 };

  if (codes) {
    const text = codes.join('\n');
    return (
      <View style={{ gap: 10 }}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: layout.captionSize + 3 }}>{L.recTitle}</Text>
        <Text style={muted}>{L.recHint}</Text>
        <Text selectable style={{ color: c.text, fontFamily: 'monospace', fontSize: layout.captionSize + 2, lineHeight: (layout.captionSize + 2) * 1.6, textAlign: 'left', writingDirection: 'ltr' }}>{text}</Text>
        <NeuButton label={L.copy} onPress={() => { Clipboard.setStringAsync(text).catch(() => {}); Share.share({ message: text }).catch(() => {}); }} fullWidth />
        <Pressable onPress={() => setSaved(!saved)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: c.primary, backgroundColor: saved ? c.primary : 'transparent' }} />
          <Text style={{ color: c.text, fontSize: layout.captionSize }}>{L.saved}</Text>
        </Pressable>
        <NeuButton label={L.done} onPress={onDone} disabled={!saved} fullWidth />
      </View>
    );
  }
  if (!setup) {
    return <Text style={err ? { color: '#DC2626', fontSize: layout.captionSize } : muted}>{err || L.loading}</Text>;
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={muted}>{L.scan}</Text>
      <View style={{ alignItems: 'center' }}><QrView uri={setup.otpauth_uri} size={200} /></View>
      <Text selectable style={{ color: c.text, fontFamily: 'monospace', fontSize: layout.captionSize + 1, textAlign: 'center', writingDirection: 'ltr' }}>{setup.secret}</Text>
      <NeuInputRow c={c} value={code} onChangeText={(v: string) => setCode(v.replace(/[^0-9 ]/g, ''))} placeholder={L.code}
        keyboardType="number-pad" maxLength={7} autoCapitalize="none" autoCorrect={false} />
      {err ? <Text style={{ color: '#DC2626', fontSize: layout.captionSize }}>{err}</Text> : null}
      <NeuButton label={L.confirm} onPress={submit} loading={busy} disabled={code.replace(/\s+/g, '').length !== 6} fullWidth />
    </View>
  );
}
