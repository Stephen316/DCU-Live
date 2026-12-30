// Text, icons and the small marks every screen draws with.

import { ReactNode, Ref, useEffect, useState } from 'react';
import { AccessibilityInfo, ColorValue, StyleProp, StyleSheet, Text, TextProps, TextStyle, View, ViewStyle, useWindowDimensions } from 'react-native';
import { Desktop, Space, Type, useTheme } from './theme';
import { IconName, ICONS } from './iconNames';
import { Ionicons } from './Ionicons';

export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: ColorValue }) {
  const theme = useTheme();
  return <Ionicons name={ICONS[name]} size={size} style={{ color: color ?? theme.ink }} aria-hidden accessibilityElementsHidden importantForAccessibility="no" />;
}

type TypeStyle = keyof typeof Type;

export function Txt({
  type = 'body', color, style, ref, ...rest
}: TextProps & { type?: TypeStyle; color?: string; style?: StyleProp<TextStyle>; ref?: Ref<React.ComponentRef<typeof Text>> }) {
  const theme = useTheme();
  return <Text ref={ref} {...rest} style={[Type[type], { color: color ?? theme.ink }, style]} />;
}

/** An icon and its words, as one line — SwiftUI's `Label`. */
export function Label({
  icon, text, color, type = 'body', style,
}: { icon: IconName; text: string; color?: string; type?: TypeStyle; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const fontSize = (Type[type] as TextStyle).fontSize ?? 17;
  return (
    <View style={[styles.label, style]}>
      <Icon name={icon} size={fontSize + 1} color={color ?? theme.ink} />
      <Txt type={type} color={color} style={styles.flexText}>{text}</Txt>
    </View>
  );
}

/** The system's Reduce Motion setting, kept current. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => subscription.remove();
  }, []);
  return reduce;
}

/**
 * The accessibility text sizes. Rows that sit side by side at default size stack at these,
 * rather than clipping a title to a few letters.
 */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= 1.35;
}

/** A desktop-sized window: wider than any phone, so sheets float rather than fill it. */
export function useWide(): boolean {
  return useWindowDimensions().width >= Desktop.wide;
}

/** Nothing to show, said plainly — `ContentUnavailableView`. */
/**
 * Diagonal lines across whatever it's laid over — how an online class is marked. It sits
 * behind the content and takes no touches.
 *
 * The lines sit at fixed places on the page, not on this view: `origin` is where this view
 * is in a frame it shares with its neighbours, so two online classes back to back read as
 * one run of lines rather than two that meet out of step.
 */
export function Hatch({ color, spacing, thickness = 1, angle = -35, origin = { x: 0, y: 0 }, style }: {
  color: string;
  /** Distance between lines, measured across them. */
  spacing: number;
  thickness?: number;
  angle?: number;
  origin?: { x: number; y: number };
  style?: StyleProp<ViewStyle>;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // A square as wide as the diagonal still covers the area once it's rotated.
  const side = Math.ceil(Math.hypot(size.width, size.height));
  // How far this view's centre is across the lines, in the shared frame; the first line goes
  // where that puts it back in step with the page.
  const radians = (angle * Math.PI) / 180;
  const across = (origin.x + size.width / 2) * -Math.sin(radians) + (origin.y + size.height / 2) * Math.cos(radians);
  const first = (((side / 2 - across) % spacing) + spacing) % spacing;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.hatch, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width !== size.width || height !== size.height) setSize({ width, height });
      }}
    >
      {side > 0 ? (
        <View style={{
          position: 'absolute', width: side, height: side,
          left: (size.width - side) / 2, top: (size.height - side) / 2,
          transform: [{ rotate: `${angle}deg` }],
        }}>
          {Array.from({ length: Math.ceil((side - first) / spacing) }, (_, i) => (
            <View key={i} style={{ position: 'absolute', left: 0, width: side, top: first + i * spacing, height: thickness, backgroundColor: color }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * A small blue "!" on a class that has something due at it. A mark of its own rather than
 * the kind's icon, so one shape means "a deadline is here" at every size, the grid included.
 */
export function DeadlineMark({ size = 16 }: { size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[styles.deadlineMark, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.tint.test }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text style={[styles.deadlineMarkText, { fontSize: size * 0.72, lineHeight: size }]} allowFontScaling={false}>!</Text>
    </View>
  );
}

export function EmptyState({
  icon, title, message, action,
}: { icon: IconName; title: string; message?: string; action?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={44} color={theme.inkSecondary} />
      <Txt type="title3" style={styles.centerText}>{title}</Txt>
      {message ? <Txt type="subheadline" color={theme.inkSecondary} style={styles.centerText}>{message}</Txt> : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hatch: { overflow: 'hidden' },
  flexText: { flexShrink: 1 },
  label: { flexDirection: 'row', alignItems: 'center', gap: Space.s },
  centerText: { textAlign: 'center' },
  deadlineMark: { alignItems: 'center', justifyContent: 'center' },
  deadlineMarkText: { color: '#FFFFFF', fontWeight: '800', textAlign: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Space.s, padding: Space.xxl },
  emptyAction: { marginTop: Space.m },
});
