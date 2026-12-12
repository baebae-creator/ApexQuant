import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { C, S, T } from '../theme';
import { Icon, type IconName } from './Icon';

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: S.rule, backgroundColor: C.border }, style]} />;
}

export function SectionTitle({
  label,
  right,
  onRight,
  style,
}: {
  label: string;
  right?: string;
  onRight?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.sectionTitle, style]}>
      <Text style={[T.micro, { color: C.textSub, flexShrink: 1 }]}>{label}</Text>
      {right ? (
        <Pressable onPress={onRight} hitSlop={10} focusable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={[T.tag, { color: C.blue }]}>{right}</Text>
          <Icon name="chevronRight" size={13} color={C.blue} strokeWidth={2.2} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  pad = 16,
  tone,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  pad?: number;
  tone?: 'green' | 'red' | 'amber' | 'blue';
}) {
  const toneStyle =
    tone === 'green'
      ? { borderColor: C.greenLine }
      : tone === 'red'
        ? { borderColor: 'rgba(239,68,68,0.42)' }
        : tone === 'amber'
          ? { borderColor: 'rgba(245,158,11,0.42)' }
          : tone === 'blue'
            ? { borderColor: 'rgba(56,189,248,0.4)' }
            : null;
  const body = (
    <View style={[styles.card, toneStyle, { padding: pad }, style]}>{children}</View>
  );
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} focusable={false} style={({ pressed }) => ({ opacity: pressed ? 0.86 : 1 })}>
      {body}
    </Pressable>
  );
}

type Tone = 'green' | 'red' | 'amber' | 'blue' | 'purple' | 'gold' | 'neutral' | 'outline';
const TONES: Record<Tone, { bg: string; fg: string; border?: string }> = {
  green: { bg: C.greenBg, fg: C.greenBright },
  red: { bg: C.redBg, fg: C.redBright },
  amber: { bg: C.amberBg, fg: C.amberBright },
  blue: { bg: C.blueBg, fg: C.blueBright },
  purple: { bg: C.purpleBg, fg: C.purple },
  gold: { bg: C.goldBg, fg: C.gold },
  neutral: { bg: C.surfaceAlt, fg: C.textSub },
  outline: { bg: 'transparent', fg: C.textSub, border: C.borderStrong },
};

export function Pill({
  label,
  tone = 'neutral',
  size = 'sm',
  icon,
  style,
}: {
  label: string;
  tone?: Tone;
  size?: 'xs' | 'sm' | 'md';
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const t = TONES[tone];
  const md = size === 'md';
  const xs = size === 'xs';
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          backgroundColor: t.bg,
          borderWidth: t.border ? 1 : 0,
          borderColor: t.border,
          borderRadius: S.pill,
          paddingHorizontal: md ? 11 : xs ? 6 : 8,
          paddingVertical: md ? 5 : xs ? 2 : 3,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={xs ? 9 : 11} color={t.fg} strokeWidth={2.2} /> : null}
      <Text style={[styles.pillText, { fontSize: md ? 12 : xs ? 9.5 : 11, color: t.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Btn({
  label,
  onPress,
  variant = 'solid',
  small,
  disabled,
  style,
  icon,
  iconRight,
  full,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'solid' | 'outline' | 'quiet' | 'green' | 'amber' | 'danger';
  small?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: IconName;
  iconRight?: IconName;
  full?: boolean;
}) {
  const map = {
    solid: { bg: C.text, fg: C.bg, border: C.text },
    outline: { bg: 'transparent', fg: C.text, border: C.borderStrong },
    quiet: { bg: 'transparent', fg: C.textSub, border: 'transparent' },
    green: { bg: C.green, fg: '#04140D', border: C.green },
    amber: { bg: C.amber, fg: '#1A1206', border: C.amber },
    danger: { bg: C.redBg, fg: C.redBright, border: 'rgba(239,68,68,0.4)' },
  } as const;
  const v = map[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      focusable={false}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        full && { flex: 1 },
        { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.4 : pressed ? 0.78 : 1 },
        style,
      ]}
    >
      {icon ? <Icon name={icon} size={small ? 13 : 16} color={v.fg} strokeWidth={2.2} /> : null}
      <Text style={{ fontSize: small ? 12 : 14, fontWeight: '700', color: v.fg, letterSpacing: -0.1 }} numberOfLines={1}>
        {label}
      </Text>
      {iconRight ? <Icon name={iconRight} size={small ? 13 : 15} color={v.fg} strokeWidth={2.2} /> : null}
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  scroll,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  scroll?: boolean;
}) {
  return (
    <View style={[styles.segment, scroll && { alignSelf: 'stretch' }]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            focusable={false}
            accessibilityLabel={o.label}
            style={[styles.segItem, on && styles.segItemOn]}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: on ? '700' : '600',
                color: on ? C.text : C.textSub,
              }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Toggle({
  value,
  onChange,
  label,
  disabled,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => !disabled && onChange(!value)}
      focusable={false}
      accessibilityLabel={label}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      hitSlop={6}
      style={[styles.track, { backgroundColor: value ? C.green : C.surfaceHi, opacity: disabled ? 0.45 : 1 }]}
    >
      <View style={[styles.knob, { alignSelf: value ? 'flex-end' : 'flex-start' }]} />
    </Pressable>
  );
}

export function Stepper({
  label,
  value,
  onChange,
  step,
  min,
  max,
  format,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step: number;
  min: number;
  max: number;
  format: (v: number) => string;
}) {
  return (
    <View style={styles.stepperRow}>
      <Text style={[T.bodySm, { flex: 1, color: C.text }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.stepper}>
        <Pressable
          onPress={() => onChange(Math.max(min, value - step))}
          focusable={false}
          accessibilityLabel={`${label} −`}
          style={styles.stepBtn}
        >
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <Text style={[T.numSm, { minWidth: 54, textAlign: 'center' }]}>{format(value)}</Text>
        <Pressable
          onPress={() => onChange(Math.min(max, value + step))}
          focusable={false}
          accessibilityLabel={`${label} +`}
          style={styles.stepBtn}
        >
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function InfoNote({
  icon = 'info',
  title,
  body,
  tone = 'neutral',
}: {
  icon?: IconName;
  title?: string;
  body: string;
  tone?: 'neutral' | 'green' | 'amber' | 'red';
}) {
  const color = tone === 'green' ? C.greenBright : tone === 'amber' ? C.amberBright : tone === 'red' ? C.redBright : C.textSub;
  return (
    <View style={[styles.note, tone === 'amber' ? { borderColor: 'rgba(245,158,11,0.3)' } : tone === 'red' ? { borderColor: 'rgba(239,68,68,0.3)' } : null]}>
      <Icon name={icon} size={15} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        {title ? <Text style={{ fontSize: 12.5, fontWeight: '700', color: C.text, marginBottom: 2 }}>{title}</Text> : null}
        <Text style={{ fontSize: 11.5, lineHeight: 17, color: C.textSub }}>{body}</Text>
      </View>
    </View>
  );
}

export function KeyValue({
  k,
  v,
  valueStyle,
}: {
  k: string;
  v: string;
  valueStyle?: StyleProp<TextStyle>;
}) {
  return (
    <View style={styles.kv}>
      <Text style={[T.meta, { flexShrink: 1 }]} numberOfLines={1}>
        {k}
      </Text>
      <Text style={[T.meta, { color: C.text, fontWeight: '600' }, valueStyle]} numberOfLines={1}>
        {v}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
    gap: 10,
  },
  card: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: S.radius,
  },
  pillText: { fontWeight: '700', letterSpacing: -0.1 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderRadius: S.radiusSm,
    borderWidth: 1,
  },
  btnSmall: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10 },
  segment: {
    flexDirection: 'row',
    backgroundColor: C.surfaceAlt,
    borderRadius: S.pill,
    padding: 3,
    gap: 2,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: C.border,
  },
  segItem: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: S.pill },
  segItemOn: { backgroundColor: C.surfaceHi },
  track: {
    width: 42,
    height: 24,
    borderRadius: S.pill,
    padding: 2,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: C.border,
  },
  knob: { width: 18, height: 18, borderRadius: 9, backgroundColor: C.white },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.surfaceAlt,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    padding: 2,
  },
  stepBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 16, fontWeight: '700', color: C.textSub },
  note: {
    flexDirection: 'row',
    gap: 9,
    padding: 12,
    borderRadius: S.radiusSm,
    backgroundColor: C.surfaceAlt,
    borderWidth: 1,
    borderColor: C.border,
  },
  kv: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 5 },
});
