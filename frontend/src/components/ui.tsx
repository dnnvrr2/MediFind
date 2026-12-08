import React, { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, ScrollView, TextInput, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './icon';
import { FontsReady, fontFamilies, Text } from './typography';
export { Text } from './typography';

const NATIVE_DRIVER = Platform.OS !== 'web';

export const colors = {
  teal: '#10796F', dark: '#202D2B', muted: '#596762', bg: '#F7F9F8', line: '#DFE6E2',
  pale: '#E8F3EF', white: '#FFFFFF', danger: '#A3312A', warning: '#805B14', neutral: '#EFF2F0',
};

export const s = StyleSheet.create({
  page: { width: '100%', maxWidth: 1100, alignSelf: 'center', padding: 20, paddingTop: 24, paddingBottom: 36, gap: 24 },
  card: { backgroundColor: colors.white, padding: 20, borderRadius: 12, borderWidth: 1, borderColor: colors.line, gap: 16 },
  list: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 12, overflow: 'hidden' },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '700', color: colors.dark, letterSpacing: -0.5 },
  heading: { fontSize: 18, lineHeight: 26, fontWeight: '600', color: colors.dark },
  text: { fontSize: 16, lineHeight: 24, color: colors.dark },
  muted: { fontSize: 14, lineHeight: 22, color: colors.muted },
  caption: { fontSize: 12, lineHeight: 18, color: colors.muted, fontWeight: '500' },
  price: { fontSize: 18, lineHeight: 26, fontWeight: '700', fontVariant: ['tabular-nums'], color: colors.dark },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  input: { flex: 1, minWidth: 80, minHeight: 50, fontSize: 16, lineHeight: 24, paddingVertical: 12, color: colors.dark, fontFamily: fontFamilies.regular },
  button: { minHeight: 48, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.teal, flexDirection: 'row', gap: 8 },
  buttonText: { color: colors.white, fontWeight: '600', fontSize: 15, lineHeight: 24, flexShrink: 1 },
  link: { color: '#08665D', fontSize: 14, lineHeight: 22, fontWeight: '600' },
  divider: { borderBottomWidth: 1, borderColor: colors.line },
});

const pageOffsets = new Map<string, number>();
export function Page({ children, sectionGap, scrollRef, scrollKey }: React.PropsWithChildren<{ sectionGap?: number; scrollKey?: string; scrollRef?: React.Ref<React.ComponentRef<typeof ScrollView>> }>) {
  const wide = useWindowDimensions().width >= 760;
  const ownRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  return <ScrollView ref={scrollRef ?? ownRef} onContentSizeChange={() => { if (scrollKey) ownRef.current?.scrollTo({ y: pageOffsets.get(scrollKey) ?? 0, animated: false }); }} onScroll={event => { if (scrollKey) pageOffsets.set(scrollKey, event.nativeEvent.contentOffset.y); }} scrollEventThrottle={100} style={{ flex: 1 }} contentContainerStyle={[s.page, wide && { paddingTop: 36, gap: 28 }, sectionGap !== undefined && { gap: sectionGap }]} keyboardShouldPersistTaps="handled">{children}</ScrollView>;
}

export function Card({ children }: React.PropsWithChildren) { return <View style={s.card}>{children}</View>; }

export function Button({ title, onPress, disabled = false, secondary = false, danger = false, icon }: {
  title: string; onPress: () => void; disabled?: boolean; secondary?: boolean; danger?: boolean; icon?: IconName;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const pressIn = () => {
    if (disabled) return;
    Animated.spring(scale, { toValue: 0.975, speed: 36, bounciness: 2, useNativeDriver: NATIVE_DRIVER }).start();
  };
  const pressOut = () => {
    Animated.spring(scale, { toValue: 1, speed: 28, bounciness: 5, useNativeDriver: NATIVE_DRIVER }).start();
  };
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable accessibilityRole="button" aria-disabled={disabled} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} onPressIn={pressIn} onPressOut={pressOut}
        style={({ pressed }) => [s.button, secondary && { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }, danger && { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.danger }, disabled && { backgroundColor: '#E3E8E5' }, pressed && { opacity: 0.86 }]}>
        {icon && <Icon name={icon} size={20} color={disabled ? colors.muted : danger ? colors.danger : secondary ? colors.teal : colors.white} />}
        <Text style={[s.buttonText, (secondary || danger || disabled) && { color: disabled ? colors.muted : danger ? colors.danger : colors.teal, flexShrink: 1 }]}>{title}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function TextLink({ title, onPress, icon }: { title: string; onPress: () => void; icon?: IconName }) {
  return <Pressable accessibilityRole="link" onPress={onPress} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start' }}>
    <Text style={[s.link, { flexShrink: 1 }]}>{title}</Text>{icon && <Icon name={icon} size={18} />}
  </Pressable>;
}

export type FilterChipOption<T extends string> = { value: T; label: string };
export function FilterChips<T extends string>({ options, selected, onSelect, accessibilityLabel = 'Filter results', style }: {
  options: readonly FilterChipOption<T>[]; selected: T; onSelect: (value: T) => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle>;
}) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0 }, style]} contentContainerStyle={{ gap: 8, paddingVertical: 2 }} accessibilityLabel={accessibilityLabel}>
    {options.map(option => {
      const active = option.value === selected;
      return <Pressable key={option.value} accessibilityRole="tab" accessibilityLabel={option.label} accessibilityState={{ selected: active }} aria-pressed={active} onPress={() => onSelect(option.value)} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: active ? colors.teal : colors.line, backgroundColor: active ? colors.pale : colors.white, opacity: pressed ? 0.82 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}>
        <Text style={{ color: active ? colors.teal : '#46544F', fontSize: 14, lineHeight: 20, fontWeight: '600' }}>{option.label}</Text>
      </Pressable>;
    })}
  </ScrollView>;
}

export function Badge({ text, warning = false, neutral = false }: { text: string; warning?: boolean; neutral?: boolean }) {
  return <View style={{ backgroundColor: neutral ? colors.neutral : warning ? '#FFF3DA' : colors.pale, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 5, alignSelf: 'flex-start', maxWidth: '100%' }}>
    <Text style={{ color: neutral ? colors.muted : warning ? colors.warning : colors.teal, fontSize: 12, lineHeight: 18, fontWeight: '500' }}>{text}</Text>
  </View>;
}

export function Back({ title }: { title: string; onBack?: () => void }) {
  return <Text accessibilityRole="header" style={s.title}>{title}</Text>;
}

export function Search({ value, onChange, onSubmit, inline = false, onDark = false, hero = false }: { value: string; onChange: (value: string) => void; onSubmit: () => void; inline?: boolean; onDark?: boolean; hero?: boolean }) {
  const fontsReady = useContext(FontsReady);
  const [focused, setFocused] = useState(false);
  const viewportWidth = useWindowDimensions().width;
  const compactHero = hero && viewportWidth < 480;
  if (hero) return <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: compactHero ? 54 : 60, backgroundColor: colors.white, borderWidth: focused ? 2 : 1, borderColor: focused ? '#A7F3D0' : '#D9E8E3', borderRadius: compactHero ? 14 : 16, paddingLeft: compactHero ? 12 : 16, paddingRight: compactHero ? 5 : 6, shadowColor: focused ? '#A7F3D0' : '#002F2B', shadowOpacity: focused ? 0.55 : 0.16, shadowRadius: focused ? 10 : 16, shadowOffset: { width: 0, height: 8 }, elevation: focused ? 5 : 3 }}>
    <Icon name="search" color={colors.muted} />
    <TextInput accessibilityLabel="Search medicine name, strength, or form" placeholder={compactHero ? 'Medicine or generic' : 'Medicine name or generic'} placeholderTextColor={colors.muted} value={value} onChangeText={onChange} onSubmitEditing={onSubmit} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} returnKeyType="search" style={[s.input, { minHeight: compactHero ? 50 : 56, paddingVertical: compactHero ? 10 : 14, paddingLeft: compactHero ? 8 : 12, fontSize: compactHero ? 15 : 16 }, !fontsReady && { fontFamily: undefined }]} autoCorrect={false} />
    {!!value && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} style={{ minWidth: 42, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={18} color={colors.muted} /></Pressable>}
    <Pressable accessibilityRole="button" accessibilityLabel="Search medicines" onPress={onSubmit} style={({ pressed }) => ({ minHeight: compactHero ? 42 : 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: compactHero ? 12 : 18, borderRadius: 12, backgroundColor: '#F59E0B', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}><Text style={{ color: '#26332F', fontSize: compactHero ? 14 : 15, lineHeight: 22, fontWeight: '700' }}>Search</Text></Pressable>
  </View>;
  return <View style={{ gap: 10, flexDirection: inline ? 'row' : 'column', alignItems: 'stretch' }}><View style={{ flex: inline ? 1 : undefined, minWidth: 0, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: '#AEBFB7', borderRadius: 8, gap: 10, paddingLeft: 14 }}>
    <Icon name="search" color={colors.muted} />
    <TextInput accessibilityLabel="Search medicine name, strength, or form" placeholder="Medicine name or generic" placeholderTextColor={colors.muted} value={value} onChangeText={onChange} onSubmitEditing={onSubmit} returnKeyType="search" style={[s.input, !fontsReady && { fontFamily: undefined }]} autoCorrect={false} />
    {!!value && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChange('')} style={{ minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={18} color={colors.muted} /></Pressable>}
    {!value && <View style={{ width: 12 }} />}
  </View><Button title={inline ? "Search" : "Search medicines"} secondary={onDark} onPress={onSubmit} /></View>;
}

export function Quantity({ value, max, onChange }: { value: number; max: number; onChange: (value: number) => void }) {
  const numScale = useRef(new Animated.Value(1)).current;
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    numScale.setValue(1.16);
    Animated.spring(numScale, { toValue: 1, speed: 30, bounciness: 6, useNativeDriver: NATIVE_DRIVER }).start();
  }, [numScale, value]);
  return <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 8, alignSelf: 'flex-start' }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Decrease quantity" disabled={value <= 1} accessibilityState={{ disabled: value <= 1 }} onPress={() => onChange(value - 1)} style={({ pressed }) => ({ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: value <= 1 ? 0.35 : pressed ? 0.65 : 1, transform: [{ scale: pressed && value > 1 ? 0.92 : 1 }] })}><Icon name="minus" size={18} color={colors.dark} /></Pressable>
    <Animated.View style={{ transform: [{ scale: numScale }] }}>
      <Text accessibilityLabel={`Quantity ${value}`} style={{ minWidth: 32, textAlign: 'center', fontWeight: '600', fontVariant: ['tabular-nums'] }}>{value}</Text>
    </Animated.View>
    <Pressable accessibilityRole="button" accessibilityLabel="Increase quantity" disabled={value >= max} accessibilityState={{ disabled: value >= max }} onPress={() => onChange(value + 1)} style={({ pressed }) => ({ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', opacity: value >= max ? 0.35 : pressed ? 0.65 : 1, transform: [{ scale: pressed && value < max ? 0.92 : 1 }] })}><Icon name="plus" size={18} color={colors.dark} /></Pressable>
  </View>;
}

export function DetailRow({ label, value }: { label: string; value: string }) {
  const narrow = useWindowDimensions().width < 380;
  return <View style={{ flexDirection: narrow ? 'column' : 'row', justifyContent: 'space-between', gap: narrow ? 3 : 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line }}>
    <Text style={[s.muted, { flexShrink: 0 }]}>{label}</Text><Text style={[s.text, { flex: narrow ? undefined : 1, textAlign: narrow ? 'left' : 'right' }]}>{value}</Text>
  </View>;
}

function useSkeletonPulse() {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 680, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
        Animated.timing(pulse, { toValue: 0.5, duration: 680, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE_DRIVER }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return pulse;
}

export function SkeletonList({ rows = 4, label = 'Loading listings' }: { rows?: number; label?: string }) {
  const pulse = useSkeletonPulse();
  return (
    <Animated.View accessibilityLabel={label} accessibilityRole="progressbar" style={[s.list, { opacity: pulse }]}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={[{ flexDirection: 'row', gap: 12, padding: 16, alignItems: 'center' }, i < rows - 1 && s.divider]}>
          <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: '#E4ECE9' }} />
          <View style={{ flex: 1, gap: 9 }}>
            <View style={{ width: i % 2 === 0 ? '62%' : '48%', height: 14, borderRadius: 7, backgroundColor: '#E4ECE9' }} />
            <View style={{ width: i % 2 === 0 ? '38%' : '52%', height: 11, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
          </View>
          <View style={{ width: 52, height: 22, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
        </View>
      ))}
    </Animated.View>
  );
}

export function SkeletonCards({ count = 3, label = 'Loading records' }: { count?: number; label?: string }) {
  const pulse = useSkeletonPulse();
  return (
    <Animated.View accessibilityLabel={label} accessibilityRole="progressbar" style={{ gap: 16, opacity: pulse }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[s.card, { gap: 12 }]}>
          <View style={s.between}>
            <View style={{ width: '44%', height: 16, borderRadius: 8, backgroundColor: '#E4ECE9' }} />
            <View style={{ width: 72, height: 24, borderRadius: 6, backgroundColor: '#E8F3EF' }} />
          </View>
          <View style={{ width: '74%', height: 13, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
          <View style={{ width: '52%', height: 12, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
        </View>
      ))}
    </Animated.View>
  );
}

export function SkeletonDetail({ label = 'Loading details' }: { label?: string }) {
  const pulse = useSkeletonPulse();
  return (
    <Animated.View accessibilityLabel={label} accessibilityRole="progressbar" style={{ gap: 18, opacity: pulse }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
        <View style={{ width: 56, height: 60, borderRadius: 12, backgroundColor: '#E4ECE9' }} />
        <View style={{ flex: 1, gap: 10 }}>
          <View style={{ width: '65%', height: 20, borderRadius: 8, backgroundColor: '#E4ECE9' }} />
          <View style={{ width: '42%', height: 14, borderRadius: 7, backgroundColor: '#EEF3F1' }} />
        </View>
      </View>
      <View style={[s.card, { gap: 14 }]}>
        <View style={{ width: '55%', height: 14, borderRadius: 7, backgroundColor: '#E4ECE9' }} />
        <View style={{ width: '82%', height: 13, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
        <View style={{ width: '48%', height: 13, borderRadius: 6, backgroundColor: '#EEF3F1' }} />
      </View>
      <View style={{ width: '100%', height: 48, borderRadius: 10, backgroundColor: '#E4ECE9' }} />
    </Animated.View>
  );
}
