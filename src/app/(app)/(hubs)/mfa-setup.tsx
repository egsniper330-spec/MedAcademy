/** mfa-setup.tsx: view status of, and set up, two-step verification (authenticator app) for the signed-in staff account. */
import { useState, useCallback } from 'react';
import { View, Text, ScrollView, useColorScheme, ActivityIndicator } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { backendClient } from '@/client/backendClient';
import { NeuCard } from '@/components/NeuCard';
import { NeuButton } from '@/components/NeuButton';
import { neuColors, useLayout, safeBottom, mutedTextStyle } from '@/lib/neu';
import { PageHeader } from '@/components/PageHeader';
import { useBackFallback } from '@/lib/useBackFallback';
import { MfaEnrollPanel } from '@/components/MfaEnrollPanel';
import { getLocale } from '@/lib/i18n';

export default function MfaSetupPage() {
  const back = useBackFallback('/sa-security');
  const c = (useColorScheme() === 'dark' ? neuColors.dark : neuColors.light);
  const layout = useLayout();
  const ar = getLocale() === 'ar';
  const [st, setSt] = useState<{ enrolled: boolean; applies: boolean; recovery_remaining?: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const load = useCallback(async () => {
    const r = await backendClient.auth.mfaStatus();
    if (r.error || !r.data) setFailed(true); else { setFailed(false); setSt(r.data); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const muted = { ...mutedTextStyle(c, 0.6), fontSize: layout.captionSize, lineHeight: layout.captionSize * 1.5 };
  const title = ar ? 'التحقق بخطوتين' : 'Two-step verification';
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.base }} contentContainerStyle={{ padding: layout.pad.md, paddingBottom: safeBottom(layout.insets.bottom) + 40, gap: 12 }}>
      <PageHeader title={title} subtitle={ar ? 'تطبيق المصادقة' : 'Authenticator app'} accentColor="#2563EB" showBack backFallback={back} />
      <NeuCard>
        {failed ? <Text style={{ color: '#DC2626' }}>{ar ? 'تعذّر تحميل الحالة.' : 'Could not load status.'}</Text>
          : !st ? <ActivityIndicator />
          : enrolling ? (
            <MfaEnrollPanel c={c} ar={ar} start={() => backendClient.auth.mfaSetup()} confirm={(code: string) => backendClient.auth.mfaConfirm(code)}
              onDone={() => { setEnrolling(false); load(); }} />
          ) : st.enrolled ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: '#16A34A', fontWeight: '700', fontSize: layout.captionSize + 3 }}>{ar ? 'مفعّل' : 'On'}</Text>
              <Text style={muted}>{ar ? `أكواد الاسترجاع المتبقية: ${st.recovery_remaining ?? 0}` : `Recovery codes left: ${st.recovery_remaining ?? 0}`}</Text>
              <Text style={muted}>{ar ? 'الكود مطلوب عند تسجيل الدخول فقط.' : 'The code is asked once at sign-in only.'}</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={{ color: '#D97706', fontWeight: '700', fontSize: layout.captionSize + 3 }}>{ar ? 'غير مفعّل' : 'Off'}</Text>
              <Text style={muted}>{ar ? 'فعّله لحماية حسابك بتطبيق مصادقة.' : 'Turn it on to protect this account with an authenticator app.'}</Text>
              <NeuButton label={ar ? 'إعداد تطبيق المصادقة' : 'Set up authenticator app'} onPress={() => setEnrolling(true)} fullWidth />
            </View>
          )}
      </NeuCard>
    </ScrollView>
  );
}
