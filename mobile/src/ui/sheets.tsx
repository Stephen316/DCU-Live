// What opens over a screen: sheets, cards and menus.

import { ReactNode, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CardInset, Desktop, Radius, Space, useTheme } from './theme';
import { IconName } from './iconNames';
import { AccessibleModal } from './AccessibleModal';
import { Icon, Txt, Label, useWide } from './basics';
import { ButtonCorner, trayRadius, trayInner, PrimaryButton, SecondaryButton } from './controls';

export const dialogHeading = Platform.OS === 'web' ? { tabIndex: -1 as const, dataSet: { dialogHeading: '' } } : {};

export const dialogBackdrop = {
  accessible: false,
  'aria-hidden': true as const,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants' as const,
  tabIndex: -1 as const,
};

/**
 * A full sheet with its own header bar — "Your groups", "Account". A page sheet on iOS,
 * full screen elsewhere.
 */
export function Sheet({
  visible, title, onClose, onDismissed, left, right, children, dismissable = true,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  /** Once it has finished sliding away (iOS), for work that should happen in view. */
  onDismissed?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  /** False while something is saving, so a swipe can't close it mid-write. */
  dismissable?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const content = (
    <>
      <View style={[styles.sheetBar, { borderBottomColor: theme.separator }]}>
        <View style={styles.sheetBarSide}>{left}</View>
        <Txt type="headline" numberOfLines={1} style={styles.sheetTitle} accessibilityRole="header" {...dialogHeading}>{title}</Txt>
        <View style={[styles.sheetBarSide, styles.sheetBarRight]}>{right}</View>
      </View>
      {children}
    </>
  );
  // A desktop window: a panel over the dimmed app, as a Mac app's sheet sits over its window.
  if (wide && Platform.OS === 'web') {
    return (
      <AccessibleModal label={title} visible={visible} transparent animationType="fade" onRequestClose={() => dismissable && onClose()} onDismiss={onDismissed}>
        <View style={[styles.scrim, styles.centred]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => dismissable && onClose()} {...dialogBackdrop} />
          <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: theme.canvas, borderColor: theme.separator }]}>{content}</View>
        </View>
      </AccessibleModal>
    );
  }
  return (
    <AccessibleModal
      label={title}
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={() => dismissable && onClose()}
      onDismiss={onDismissed}
    >
      <View accessibilityViewIsModal style={[styles.fill, { backgroundColor: theme.canvas, paddingTop: Platform.OS === 'ios' ? 0 : insets.top }]}>
        {content}
      </View>
    </AccessibleModal>
  );
}

/** A card that rises from the bottom over a dimmed screen: questions and short choices. */
export function BottomCard({
  title, visible, onClose, children, dismissable = true, onDismissed,
}: {
  title: string;
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  dismissable?: boolean;
  /** iOS: once the card has finished going away. */
  onDismissed?: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // In a desktop window the card is a dialog in the middle, not a tray at the far bottom.
  const wide = useWide();
  return (
    <AccessibleModal label={title} visible={visible} transparent animationType="fade" onRequestClose={() => dismissable && onClose()} onDismiss={onDismissed}>
      <View style={[styles.scrim, wide && styles.centred]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => dismissable && onClose()} {...dialogBackdrop} />
        <View
          accessibilityViewIsModal
          style={[
            styles.bottomCard,
            {
              backgroundColor: theme.surface, paddingBottom: Space.xl + (wide ? 0 : insets.bottom),
              borderTopLeftRadius: trayRadius(insets.bottom), borderTopRightRadius: trayRadius(insets.bottom),
            },
            wide && styles.dialog,
          ]}
        >
          {wide ? <View style={styles.dialogTop} /> : <View style={[styles.grabber, { backgroundColor: theme.rail }]} />}
          {/* A dialog's corners are drawn round its buttons'; a tray's buttons round the screen's. */}
          <ButtonCorner.Provider value={wide ? Radius.control : trayInner(insets.bottom)}>
            <ScrollView bounces={false} contentContainerStyle={styles.bottomCardContent}>{children}</ScrollView>
          </ButtonCorner.Provider>
        </View>
      </View>
    </AccessibleModal>
  );
}

/**
 * A confirmation step drawn in the app's own idiom: the orange that means "reported
 * cancelled" everywhere else, and a button that repeats the action rather than saying OK.
 * Dismisses before running the action, so a slow network never looks like a dead button.
 */
export function ConfirmSheet({
  visible, title, message, confirmTitle, icon, tint, fill, onConfirm, onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmTitle: string;
  icon: IconName;
  tint: string;
  fill?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  return (
    <BottomCard title={title} visible={visible} onClose={onClose}>
      <View style={styles.confirmBody}>
        <Icon name={icon} size={30} color={tint} />
        <Txt type="headline" style={styles.centerText} accessibilityRole="header" {...dialogHeading}>{title}</Txt>
        <Txt type="subheadline" color={theme.inkSecondary} style={styles.centerText}>{message}</Txt>
      </View>
      <View style={styles.buttonStack}>
        <PrimaryButton title={confirmTitle} fill={fill} onPress={() => { onClose(); onConfirm(); }} />
        <SecondaryButton title="Not now" onPress={onClose} />
      </View>
    </BottomCard>
  );
}

export interface SheetAction {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  /** The choice in force, ticked — for a menu that picks one of several. */
  selected?: boolean;
  onPress: () => void;
}

/** A short list of choices with an optional question above them — a menu or a dialog. */
export function ActionSheet({
  visible, title, message, actions, onClose,
}: { visible: boolean; title?: string; message?: string; actions: SheetAction[]; onClose: () => void }) {
  const theme = useTheme();
  // The list sits in the card's top corners, the same inset as the buttons below, so it takes
  // their radius and curves round the same corner centres.
  const wide = useWide();
  const insets = useSafeAreaInsets();
  // iOS ignores a modal presented while another is still animating away, and an action here
  // often opens one (a sheet, or the next question). So on iOS the action waits for this
  // card to finish dismissing, with a fallback in case that callback never comes.
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
  };
  const choose = (action: SheetAction) => {
    if (Platform.OS === 'ios') {
      pending.current = action.onPress;
      onClose();
      setTimeout(runPending, 700);
    } else {
      onClose();
      action.onPress();
    }
  };
  return (
    <BottomCard title={title ?? "Choose an action"} visible={visible} onClose={onClose} onDismissed={runPending}>
      {title || message ? (
        <View style={styles.actionHeader}>
          {title ? <Txt type="headline" style={styles.centerText} accessibilityRole="header" {...dialogHeading}>{title}</Txt> : null}
          {message ? <Txt type="footnote" color={theme.inkSecondary} style={styles.centerText}>{message}</Txt> : null}
        </View>
      ) : null}
      <View style={[styles.card, { backgroundColor: theme.raised, borderRadius: wide ? Radius.control : trayInner(insets.bottom) }]}>
        {actions.map((action, i) => (
          <View key={action.label}>
            {i > 0 ? <View style={[styles.hairline, { backgroundColor: theme.separator }]} /> : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => choose(action)}
              style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.6 }]}
            >
              {action.icon ? (
                <Label icon={action.icon} text={action.label} color={action.destructive ? theme.destructive : theme.accent} />
              ) : (
                <Txt color={action.destructive ? theme.destructive : theme.accent}>{action.label}</Txt>
              )}
            </Pressable>
          </View>
        ))}
      </View>
      <View style={styles.buttonStack}>
        <SecondaryButton title="Cancel" onPress={onClose} />
      </View>
    </BottomCard>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  card: { borderRadius: Radius.card, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: CardInset.x },
  centerText: { textAlign: 'center' },
  sheetBar: {
    flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: Space.l, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetBarSide: { flex: 1, flexDirection: 'row' },
  sheetBarRight: { justifyContent: 'flex-end' },
  sheetTitle: { flex: 2, textAlign: 'center' },
  scrim: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.4)' },
  bottomCard: { paddingHorizontal: Space.xl, maxHeight: '85%' },
  centred: { justifyContent: 'center', alignItems: 'center', padding: Space.xl },
  // Concentric with the buttons and lists in its corners, `Space.xl` in from its edge.
  dialog: { width: '100%', maxWidth: Desktop.dialog, borderRadius: Radius.dialog },
  dialogTop: { height: Space.xl },
  panel: {
    width: '100%', maxWidth: Desktop.panel, height: '100%', maxHeight: 760, borderRadius: Radius.panel,
    borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden',
  },
  bottomCardContent: { gap: Space.l },
  grabber: { width: 36, height: 5, borderRadius: 3, alignSelf: 'center', marginTop: Space.s, marginBottom: Space.l },
  confirmBody: { alignItems: 'center', gap: Space.m, paddingTop: Space.s },
  buttonStack: { gap: Space.s },
  actionHeader: { gap: Space.xs, alignItems: 'center' },
  actionRow: { minHeight: 52, justifyContent: 'center', paddingHorizontal: CardInset.x },
});
