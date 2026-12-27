import React from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, ViewStyle } from 'react-native';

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

const s = StyleSheet.create({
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
