import React from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Folder } from './lib/library';

export const colors = {
  accent: '#1a73e8',
  ink: '#1f2933',
  mute: '#667085',
  line: '#e4e7ec',
  bg: '#f5f6f8',
  card: '#ffffff',
  danger: '#d92d20',
  path: '#f97316',
  ok: '#12805c',
  warn: '#a15c07',
};

export function Button(props: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'plain' | 'danger';
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const kind = props.kind ?? 'plain';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        s.btn,
        kind === 'primary' && { backgroundColor: colors.accent, borderColor: colors.accent },
        props.disabled && { opacity: 0.4 },
        pressed && { opacity: 0.7 },
        props.style,
      ]}>
      <Text
        style={[
          s.btnText,
          kind === 'primary' && { color: '#fff' },
          kind === 'danger' && { color: colors.danger },
        ]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

/** Yes/no question. Alert.alert does nothing on web, so fall back to the browser dialog there. */
export function confirm(title: string, message: string, action: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onYes();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onYes },
  ]);
}

export function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

/** A row of folder names to choose between; the first entry stands for "none". */
export function FolderChips(props: {
  folders: Folder[];
  value: string | null;
  noneLabel: string;
  onChange: (id: string | null) => void;
  onNew?: () => void;
  inset?: number;
}) {
  const chip = (key: string, label: string, on: boolean, press: () => void) => (
    <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={press} style={[s.chip, on && s.chipOn]}>
      <Text style={[s.chipText, on && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingHorizontal: props.inset ?? 0 }}>
      {chip('none', props.noneLabel, props.value === null, () => props.onChange(null))}
      {props.folders.map((f) => chip(f.id, f.name, props.value === f.id, () => props.onChange(f.id)))}
      {props.onNew && chip('new', '+ Folder', false, props.onNew)}
    </ScrollView>
  );
}

/** A panel that slides over the bottom of the screen. Drawn in place, not as a system pop-up (see AddMapScreen). */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={s.cover} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable accessibilityLabel="Close" style={{ flex: 1 }} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <Text style={s.sheetTitle} numberOfLines={2}>{title}</Text>
        {children}
        <Button label="Cancel" onPress={onClose} />
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  chip: {
    minHeight: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center',
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  cover: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(16,24,40,0.45)' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: colors.ink, marginBottom: 4 },
  btn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { fontSize: 15, fontWeight: '600', color: colors.ink },
});

/** A two-way question. Resolves true for the first choice, false for the second. */
export function confirmChoice(title: string, message: string, first: string, second: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}\n\nOK = ${first}. Cancel = ${second}.`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: second, onPress: () => resolve(false) },
      { text: first, onPress: () => resolve(true) },
    ], { cancelable: false }),
  );
}
