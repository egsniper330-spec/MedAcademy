/**
 * HubScreen — one shared landing page for every Super Admin section.
 *
 * The Super Admin menu has seven sections (Dashboard, People, Learning, Money,
 * Security & Monitoring, Reports, Platform Settings). Each section that has more
 * than one destination is a hub built from this component: a title plus labelled
 * groups of cards. Each card opens the EXISTING screen; nothing is re-implemented.
 * A feature appears in exactly one hub.
 */
import { useState } from 'react';
import { ScrollView, View, Text, Pressable, useColorScheme } from 'react-native';
import { useRouter } from 'expo-router';
import type { RelativePathString } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { PageHeader } from '@/components/PageHeader';
import Bell from '@/components/Bell';
import { markEntryIntent } from '@/lib/navigation/navIntent';
import { neuColors, neuFlatStyle, neuPressedStyle, useLayout, safeBottom, mutedTextStyle } from '@/lib/neu';

export interface HubItem {
  icon: React.ElementType;
  label: string;
  description: string;
  color: string;
  path: string;
  badge?: string;
}
export interface HubSection { title: string; items: HubItem[] }

type Palette = typeof neuColors.light;

function HubCard({ item, isDark, c }: { item: HubItem; isDark: boolean; c: Palette }) {
  const router = useRouter();
  const [pressed, setPressed] = useState(false);
  const Icon = item.icon;
  return (
    <Pressable
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onPress={() => {
        // Hub → destination is a nested entry: the destination shows Back.
        const path = item.path;
        markEntryIntent(path, 'nested');
        router.push(path as RelativePathString);
      }}
      accessibilityRole="button"
      accessibilityLabel={item.label}
    >
      <View style={[
        pressed ? neuPressedStyle(isDark) : neuFlatStyle(isDark),
        { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 10 },
      ]}>
        <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: `${item.color}18`, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={20} color={item.color} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: c.text }} numberOfLines={1}>{item.label}</Text>
          <Text style={{ fontSize: 12, ...mutedTextStyle(c, 0.5), marginTop: 2 }} numberOfLines={2}>{item.description}</Text>
        </View>
        {item.badge ? (
          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: `${item.color}22` }}>
            <Text style={{ fontSize: 10, fontWeight: '800', color: item.color }}>{item.badge}</Text>
          </View>
        ) : null}
        <ChevronRight size={18} color={`${c.text}33`} />
      </View>
    </Pressable>
  );
}

export function HubScreen({
  title, subtitle, accentColor, sections, header,
}: {
  title: string;
  subtitle: string;
  accentColor: string;
  sections: HubSection[];
  /** Optional content (e.g. live stats) rendered above the cards. */
  header?: React.ReactNode;
}) {
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const c = isDark ? neuColors.dark : neuColors.light;
  const layout = useLayout();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.base }} contentContainerStyle={{ paddingBottom: Math.max(layout.roleTabsBottom(), safeBottom(layout.insets.bottom)) }}>
      <PageHeader title={title} subtitle={subtitle} accentColor={accentColor} rightAction={<Bell />} />
      <View style={{ paddingHorizontal: layout.screenPx, paddingBottom: 32 }}>
        {header}
        {sections.map(sec => (
          <View key={sec.title}>
            <Text style={{ fontSize: 11, fontWeight: '800', ...mutedTextStyle(c, 0.38), textTransform: 'uppercase', letterSpacing: 1.4, marginBottom: 10, marginTop: 18 }}>
              {sec.title}
            </Text>
            {sec.items.map(it => <HubCard key={it.path} item={it} isDark={isDark} c={c} />)}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
