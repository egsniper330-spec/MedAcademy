/** ThemeSetting: Dark (default) / Light / System selector. Stored on the device; applies immediately. */
import React, { useSyncExternalStore } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';
import { Moon } from 'lucide-react-native';
import { NeuCard } from '@/components/NeuCard';
import { neuColors, useLayout } from '@/lib/neu';
import { useTranslation } from '@/lib/i18n';
import {
  getThemePreference, setThemePreference, subscribeThemePreference, type ThemePreference,
} from '@/lib/themePreference';

const OPTIONS: { value: ThemePreference; en: string; ar: string }[] = [
  { value: 'dark', en: 'Dark', ar: 'داكن' },
  { value: 'light', en: 'Light', ar: 'فاتح' },
  { value: 'system', en: 'System', ar: 'النظام' },
];

export function ThemeSetting({ style }: { style?: object }) {
  const c = useColorScheme() === 'dark' ? neuColors.dark : neuColors.light;
  const layout = useLayout();
  const { isRTL } = useTranslation();
  const pref = useSyncExternalStore(subscribeThemePreference, getThemePreference);
  return (
    <View style={[{ marginBottom: 20 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Moon size={14} color={`${c.text}99`} />
        <Text accessibilityRole="header" style={{ fontSize: layout.captionSize - 1, fontWeight: '800', color: `${c.text}99`, textTransform: 'uppercase', letterSpacing: 0.9 }}>
          {isRTL ? 'المظهر' : 'Appearance'}
        </Text>
      </View>
      <NeuCard radius={18} style={{ padding: 10, flexDirection: 'row', gap: 8 }}>
        {OPTIONS.map((o) => {
          const sel = pref === o.value;
          return (
            <Pressable
              key={o.value}
              onPress={() => void setThemePreference(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: sel }}
              style={{
                flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1,
                borderColor: sel ? `${c.primary}66` : `${c.text}12`,
                backgroundColor: sel ? `${c.primary}12` : 'transparent',
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: sel ? '800' : '600', color: sel ? c.primary : c.text }}>
                {isRTL ? o.ar : o.en}
              </Text>
            </Pressable>
          );
        })}
      </NeuCard>
    </View>
  );
}
