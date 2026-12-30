// The grouped list and its rows.

import { Children, isValidElement, ReactNode, Ref, useContext, useRef } from 'react';
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CardInset, Desktop, elevation, MIN_TARGET, Radius, Space, useTheme, withAlpha } from './theme';
import { IconName } from './iconNames';
import { Icon, Txt } from './basics';
import { AppSwitch, ButtonCorner } from './controls';

/** A grouped list on the app's canvas. */
export function ListScroll({
  children, refreshing, onRefresh, contentStyle, footer, onDragChange, scrollRef, onViewport,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  /** Pinned under the list, over the canvas — a summary that stays while the list scrolls. */
  footer?: ReactNode;
  /** A finger on the list and off it again — the tutorial hides its card meanwhile. */
  onDragChange?: (dragging: boolean) => void;
  /** For scrolling the list to a row of its own accord. */
  scrollRef?: Ref<React.ComponentRef<typeof ScrollView>>;
  /** The part of the list on screen — how far it's scrolled, and how tall the view is. */
  onViewport?: (offsetY: number, height: number) => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const viewport = useRef({ offsetY: 0, height: 0 });
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <ScrollView
        ref={scrollRef}
        onLayout={onViewport && ((e) => {
          viewport.current.height = e.nativeEvent.layout.height;
          onViewport(viewport.current.offsetY, viewport.current.height);
        })}
        onScroll={onViewport && ((e) => {
          viewport.current.offsetY = e.nativeEvent.contentOffset.y;
          onViewport(viewport.current.offsetY, viewport.current.height);
        })}
        scrollEventThrottle={onViewport ? 32 : undefined}
        style={styles.fill}
        contentContainerStyle={[styles.listContent, styles.readable, { paddingBottom: Space.xxl + (footer ? 0 : insets.bottom) }, contentStyle]}
        keyboardShouldPersistTaps="handled"
        onScrollBeginDrag={onDragChange && (() => onDragChange(true))}
        onScrollEndDrag={onDragChange && (() => onDragChange(false))}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.inkSecondary} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

/**
 * A group of rows on a white card (Notra's: a soft shadow on light, a hairline border on
 * dark), with hairlines between them and optional words above and below. `bare` puts the rows straight on the canvas — an introduction, or a button that
 * stands on its own.
 */
export function Section({
  header, footer, children, bare,
}: { header?: string; footer?: ReactNode; children?: ReactNode; bare?: boolean }) {
  const theme = useTheme();
  const outerCorner = useContext(ButtonCorner);
  const rows = Children.toArray(children);
  if (rows.length === 0 && !header && !footer) return null;
  return (
    <View style={styles.section}>
      {header ? (
        <Txt type="footnote" color={theme.inkSecondary} style={styles.sectionHeader} accessibilityRole="header">
          {header}
        </Txt>
      ) : null}
      {rows.length > 0 ? (
        // A bare section's buttons stand where a card would, so they curve as the cards round them do.
        <ButtonCorner.Provider value={bare ? Radius.card : outerCorner}>
          <View style={bare ? undefined : [styles.card, { backgroundColor: theme.surface }, elevation(theme)]}>
            {rows.map((row, i) => (
              <View key={isValidElement(row) && row.key != null ? row.key : i}>
                {i > 0 && !bare ? <View style={[styles.hairline, { backgroundColor: theme.separator }]} /> : null}
                {row}
              </View>
            ))}
          </View>
        </ButtonCorner.Provider>
      ) : null}
      {footer ? (
        typeof footer === 'string' ? (
          <Txt type="footnote" color={theme.inkSecondary} style={styles.sectionFooter}>{footer}</Txt>
        ) : (
          <View style={styles.sectionFooter}>{footer}</View>
        )
      ) : null}
    </View>
  );
}

/** One row. Tappable when it has an `onPress`, lifting onto the raised slate while pressed. */
export function Row({
  children, onPress, disabled, style, accessibilityLabel, accessibilityHint,
}: {
  children: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const theme = useTheme();
  if (!onPress) return <View style={[styles.row, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.raised }, disabled && styles.disabled, style]}
    >
      {children}
    </Pressable>
  );
}

/**
 * A tappable row that reads as an action. With an icon, as Notra lists its settings: the icon
 * in a tinted rounded square, the words in ink, and a chevron when it opens somewhere else.
 * Without one, the words alone in the accent, as a link. Destructive rows are red either way.
 */
export function ActionRow({
  title, icon, onPress, destructive, disabled, busy, tint, chevron, detail,
}: {
  title: string;
  icon?: IconName;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** The icon's colour, when it isn't the accent: green for "done", say. */
  tint?: string;
  /** Opens a page or a sheet, rather than doing the thing there and then. */
  chevron?: boolean;
  /** A value on the right, such as the alert time chosen. */
  detail?: string;
}) {
  const theme = useTheme();
  const color = destructive ? theme.destructive : tint ?? theme.accent;
  return (
    <Row onPress={onPress} disabled={disabled || busy} accessibilityLabel={detail ? `${title}, ${detail}` : title}>
      <View style={styles.rowLine}>
        {icon ? (
          <View style={styles.actionLead}>
            <View style={[styles.iconTile, { backgroundColor: withAlpha(color, theme.scheme === 'dark' ? 0.2 : 0.12) }]}>
              <Icon name={icon} size={17} color={color} />
            </View>
            <Txt color={destructive ? theme.destructive : theme.ink} style={styles.flexText}>{title}</Txt>
          </View>
        ) : (
          <Txt color={color} style={styles.flexText}>{title}</Txt>
        )}
        {busy ? (
          <ActivityIndicator color={theme.inkSecondary} />
        ) : detail || chevron ? (
          <View style={styles.actionTrail}>
            {detail ? <Txt type="subheadline" color={theme.inkSecondary}>{detail}</Txt> : null}
            {chevron ? <Icon name="forward" size={16} color={theme.inkTertiary} /> : null}
          </View>
        ) : null}
      </View>
    </Row>
  );
}

/** A person or a module as a round badge: initials in white on a colour. */
export function Avatar({ text, color, size = 32 }: { text: string; color: string; size?: number }) {
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text style={[styles.avatarText, { fontSize: size * 0.38 }]} allowFontScaling={false}>{text}</Text>
    </View>
  );
}

/**
 * A tab's title bar, the same on every tab: the title centred and bold, an optional line under
 * it, and a control either side. It sits on the canvas with no rule beneath, as Notra's pages
 * open; the cards below are what set the content apart.
 */
export function ScreenHeader({
  title, subtitle, left, right,
}: { title: string; subtitle?: ReactNode; left?: ReactNode; right?: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screenHeader, { paddingTop: insets.top + Space.xs, backgroundColor: theme.canvas }]}>
      <View style={styles.screenHeaderSide}>{left}</View>
      <View style={styles.screenHeaderTitle}>
        <Txt type="title3" numberOfLines={1} style={styles.bold} accessibilityRole="header"
          {...(Platform.OS === 'web' ? { tabIndex: -1, dataSet: { screenHeading: '' } } : {})}>{title}</Txt>
        {typeof subtitle === 'string' ? (
          <Txt type="footnote" color={theme.inkSecondary} numberOfLines={1}>{subtitle}</Txt>
        ) : subtitle ?? null}
      </View>
      <View style={[styles.screenHeaderSide, styles.screenHeaderRight]}>{right}</View>
    </View>
  );
}

/** "Name ……… Stephen Harcourt" */
export function LabeledRow({ label, value }: { label: string; value: string }) {
  const theme = useTheme();
  return (
    <Row>
      <View style={styles.labeled}>
        <Txt>{label}</Txt>
        <Txt color={theme.inkSecondary} style={styles.labeledValue} selectable>{value}</Txt>
      </View>
    </Row>
  );
}

export function ToggleRow({ value, onChange, label }: { value: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <Row>
      <View style={styles.rowLine}>
        <View style={styles.fill} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Txt>{label}</Txt></View>
        <AppSwitch value={value} onValueChange={onChange} accessibilityLabel={label} />
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flexText: { flexShrink: 1 },
  listContent: { paddingTop: Space.s },
  readable: { width: '100%', maxWidth: Desktop.readable, alignSelf: 'center' },
  // A card's worth of air between groups, so each heading reads as starting the next one.
  section: { marginHorizontal: Space.l, marginTop: Space.xl },
  // In line with the text in the card below: `CardInset.x` from its edge.
  sectionHeader: { marginBottom: Space.xs + 2, marginHorizontal: CardInset.x, fontWeight: '600' },
  sectionFooter: { marginTop: Space.xs + 2, marginHorizontal: CardInset.x },
  card: { borderRadius: Radius.card, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: CardInset.x },
  row: { minHeight: MIN_TARGET, paddingHorizontal: CardInset.x, paddingVertical: CardInset.y, justifyContent: 'center' },
  rowLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.s },
  labeled: { flexDirection: 'row', justifyContent: 'space-between', gap: Space.m, flexWrap: 'wrap' },
  labeledValue: { flexShrink: 1, textAlign: 'right' },
  disabled: { opacity: 0.4 },
  bold: { fontWeight: '700' },
  actionLead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Space.m },
  actionTrail: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  iconTile: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontWeight: '700' },
  screenHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Space.s, paddingBottom: Space.s, minHeight: 52 },
  screenHeaderSide: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  screenHeaderRight: { justifyContent: 'flex-end' },
  screenHeaderTitle: { flexShrink: 1, maxWidth: '64%', alignItems: 'center' },
});
