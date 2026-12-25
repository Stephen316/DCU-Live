// Buttons, switches and pickers.

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { concentric, MIN_TARGET, Radius, screenCorner, Space, useTheme, withAlpha } from './theme';
import { IconName } from './iconNames';
import { withShinyPlus } from './PlusWord';
import { choiceKeys, spaceKey } from './accessibility';
import { Icon, Txt, useReduceMotion } from './basics';

const SWITCH = { width: 51, height: 31, thumb: 27 };

const SWITCH_INSET = (SWITCH.height - SWITCH.thumb) / 2;

/**
 * The app's on/off switch: accent when on — not system green, which means "confirmed"
 * everywhere else here — with a white knob, as iOS draws it. The browser's own switch is a
 * thin Material track with the knob hanging over its ends, so the web build draws this one
 * itself; the phone keeps its native switch.
 */
export function AppSwitch({
  value, onValueChange, accessibilityLabel,
}: { value: boolean; onValueChange: (value: boolean) => void; accessibilityLabel?: string }) {
  const theme = useTheme();
  const reduceMotion = useReduceMotion();
  const [on] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.timing(on, {
      toValue: value ? 1 : 0, duration: reduceMotion ? 0 : 180, easing: Easing.out(Easing.quad), useNativeDriver: false,
    }).start();
  }, [on, value, reduceMotion]);
  if (Platform.OS !== 'web') {
    return (
      <Switch
        value={value}
        onValueChange={onValueChange}
        accessibilityLabel={accessibilityLabel}
        trackColor={{ true: theme.accent, false: theme.raised }}
        thumbColor={Platform.OS === 'ios' ? undefined : '#FFFFFF'}
      />
    );
  }
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      {...spaceKey(() => onValueChange(!value))}
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
    >
      <Animated.View
        style={[
          styles.switchTrack,
          { backgroundColor: on.interpolate({ inputRange: [0, 1], outputRange: [theme.raised, theme.accent] }) },
        ]}
      >
        <Animated.View
          style={[
            styles.switchThumb,
            { transform: [{ translateX: on.interpolate({ inputRange: [0, 1], outputRange: [0, SWITCH.width - SWITCH.thumb - 2 * SWITCH_INSET] }) }] },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

/**
 * The radius a big button takes where it sits. Normally `Radius.control`; along the foot of a
 * popup on a rounded-screen phone, the buttons are in the screen's own corners, and
 * `BottomCard` hands them the radius concentric with those.
 */
export const ButtonCorner = createContext<number>(Radius.control);

/**
 * A tray's top corners. On a rounded-screen phone, the screen's own radius, as the system's
 * sheets have it; on a square screen, a dialog's, drawn round the controls inside.
 */
export function trayRadius(bottomInset: number): number {
  return screenCorner(bottomInset) || Radius.dialog;
}

/** What sits `Space.xl` inside a tray — its buttons and lists — curving round the tray's corners. */
export function trayInner(bottomInset: number): number {
  return concentric(trayRadius(bottomInset), Space.xl);
}

/**
 * The one action a screen is for: sign in, continue, report it. Full width, filled. The
 * fill is a parameter so reporting a class cancelled is filled with the cancellation orange.
 */
export function PrimaryButton({
  title, onPress, disabled, busy, fill, foreground,
}: { title: string; onPress: () => void; disabled?: boolean; busy?: boolean; fill?: string; foreground?: string }) {
  const theme = useTheme();
  const corner = useContext(ButtonCorner);
  const fg = foreground ?? (fill ? '#FFFFFF' : theme.onAccent);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
      // Disabled drops the whole control, text and fill together.
      style={({ pressed }) => [
        styles.bigButton,
        { borderRadius: corner, backgroundColor: fill ?? theme.accent, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 },
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : null}
      <Txt type="headline" color={fg} style={styles.centerText}>{withShinyPlus(title, 'onFill')}</Txt>
    </Pressable>
  );
}

/** The alternative to a primary action — "Not now". Same shape, quieter fill. */
export function SecondaryButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme();
  const corner = useContext(ButtonCorner);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [styles.bigButton, { borderRadius: corner, backgroundColor: theme.raised, opacity: disabled ? 0.4 : pressed ? 0.8 : 1 }]}
    >
      <Txt color={theme.ink} style={styles.centerText}>{title}</Txt>
    </Pressable>
  );
}

/**
 * A small inline action inside a row, such as "This is right" on a deadline. The chip is
 * sized to its words; the hit area is padded out to 44pt so a thumb can find it.
 */
export function InlineAction({ title, onPress, tint, disabled, label }: { title: string; onPress: () => void; tint?: string; disabled?: boolean; label?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      hitSlop={{ top: 8, bottom: 8 }}
      style={({ pressed }) => [styles.inlineTarget, { opacity: pressed ? 0.6 : disabled ? 0.4 : 1 }]}
    >
      <View style={[styles.inlineChip, { backgroundColor: theme.raised }]}>
        <Txt type="footnote" color={tint ?? theme.accent} style={styles.medium}>{title}</Txt>
      </View>
    </Pressable>
  );
}

/**
 * A plain text button for a header bar: "Done", "Cancel". `dimmed` looks like `disabled` but
 * still takes the press, so a form can say then what's missing rather than nagging beforehand.
 */
export function BarButton({
  title, onPress, disabled, dimmed, bold,
}: { title: string; onPress: () => void; disabled?: boolean; dimmed?: boolean; bold?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={10}
      style={styles.barButton}
    >
      <Txt color={theme.accent} style={[bold && styles.semibold, (disabled || dimmed) && styles.disabled]}>{title}</Txt>
    </Pressable>
  );
}

/**
 * A small capsule for a header: "Edit" on a tinted pill, or filled violet while it's the thing
 * to press next ("Done"). An icon-only one is a circle, as the + for a new deadline is.
 */
export function PillButton({
  title, icon, onPress, filled, disabled, label,
}: { title?: string; icon?: IconName; onPress: () => void; filled?: boolean; disabled?: boolean; label?: string }) {
  const theme = useTheme();
  const ink = filled ? theme.onAccent : theme.accent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={8}
      style={({ pressed }) => [
        styles.pillButton,
        !title && styles.pillRound,
        { backgroundColor: filled ? theme.accent : withAlpha(theme.accent, theme.scheme === 'dark' ? 0.2 : 0.1), opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}
    >
      {icon ? <Icon name={icon} size={title ? 15 : 20} color={ink} /> : null}
      {title ? <Txt type="subheadline" color={ink} style={styles.semibold}>{title}</Txt> : null}
    </Pressable>
  );
}

export function IconButton({
  icon, onPress, label, disabled, color, size = 22,
}: { icon: IconName; onPress: () => void; label: string; disabled?: boolean; color?: string; size?: number }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.iconButton, { opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}
    >
      <Icon name={icon} size={size} color={color ?? theme.accent} />
    </Pressable>
  );
}

/**
 * A segmented control, for a few mutually exclusive choices — drawn as the tab bar and the
 * Pending / Completed pills are: a violet pill behind the chosen segment, sliding to the next.
 */
export function Segmented<T extends string>({
  options, value, onChange, label,
}: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string }) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const segmentWidth = options.length > 0 ? width / options.length : 0;
  const index = Math.max(options.findIndex((option) => option.value === value), 0);
  const [offset] = useState(() => new Animated.Value(0));
  const lastWidth = useRef(0);

  // A new width is a layout, not a move: jump there. A new choice slides.
  useEffect(() => {
    const target = index * segmentWidth;
    if (lastWidth.current !== segmentWidth) {
      lastWidth.current = segmentWidth;
      offset.setValue(target);
      return;
    }
    Animated.timing(offset, { toValue: target, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [index, segmentWidth, offset]);

  return (
    <View
      style={[styles.segmented, { backgroundColor: theme.raised }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.segmentPill, { width: segmentWidth, backgroundColor: theme.accent, transform: [{ translateX: offset }] }]}
        />
      ) : null}
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="radio"
            {...choiceKeys(selected)}
            aria-checked={selected}
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [styles.segment, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Txt type="subheadline" color={selected ? theme.onAccent : theme.inkSecondary} style={selected ? styles.semibold : undefined}>
              {option.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Spinner({ label }: { label?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.spinner}>
      <ActivityIndicator color={theme.inkSecondary} />
      {label ? <Txt type="subheadline" color={theme.inkSecondary}>{label}</Txt> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  switchTrack: { width: SWITCH.width, height: SWITCH.height, borderRadius: SWITCH.height / 2, padding: SWITCH_INSET },
  switchThumb: {
    width: SWITCH.thumb, height: SWITCH.thumb, borderRadius: SWITCH.thumb / 2, backgroundColor: '#FFFFFF',
    boxShadow: '0 2px 4px rgba(0, 0, 0, 0.2)',
  },
  disabled: { opacity: 0.4 },
  bigButton: {
    minHeight: MIN_TARGET, paddingHorizontal: Space.l, paddingVertical: Space.m,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Space.s, alignSelf: 'stretch',
  },
  centerText: { textAlign: 'center' },
  inlineTarget: { minHeight: MIN_TARGET, justifyContent: 'center' },
  inlineChip: { borderRadius: Radius.control, paddingHorizontal: Space.m, paddingVertical: Space.xs + Space.xxs },
  medium: { fontWeight: '500' },
  semibold: { fontWeight: '600' },
  pillButton: { flexDirection: 'row', alignItems: 'center', gap: Space.xs, minHeight: 34, paddingHorizontal: Space.m, borderRadius: 999, marginHorizontal: Space.xs },
  pillRound: { width: 36, height: 36, paddingHorizontal: 0, justifyContent: 'center' },
  barButton: { minHeight: MIN_TARGET, justifyContent: 'center', paddingHorizontal: Space.xs },
  iconButton: { minWidth: MIN_TARGET, minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
  segmented: { flexDirection: 'row', borderRadius: 999, padding: 3 },
  segment: { flex: 1, minHeight: MIN_TARGET - 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Space.s },
  segmentPill: { position: 'absolute', top: 3, bottom: 3, left: 3, borderRadius: 999 },
  spinner: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Space.s, padding: Space.xl },
});
