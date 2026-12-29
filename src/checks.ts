import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { hand, openText } from './keep';
import { Check, fromCsv, toCsv } from './lib/checks';

/** Accuracy checks made on this phone, and those of others that were added. Kept apart from the maps. */
const KEY = 'mapmaker.checks.v1', ME = 'mapmaker.me.v1';
type State = { all: Check[]; me: string; loaded: boolean };
let state: State = { all: [], me: '', loaded: false };
const listeners = new Set<() => void>();
const say = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

let loading: Promise<void> | null = null;
/** Nothing is written before what is there has been read, or it would be lost. */
export const loadChecks = () => (loading ??= (async () => {
  const [text, me] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(ME)]);
  let old: Check[] = [];
  try { const v: unknown = JSON.parse(text ?? '[]'); if (Array.isArray(v)) old = v as Check[]; } catch { await AsyncStorage.setItem(`${KEY}.damaged`, text!).catch(() => {}); }
  say({ all: [...old, ...state.all], me: state.me || me || '', loaded: true });
})().catch((e) => { loading = null; throw e; }));
async function set(change: (all: Check[]) => Check[]) {
  await loadChecks();
  say({ all: change(state.all) });
  await AsyncStorage.setItem(KEY, JSON.stringify(state.all));
}

export const useChecks = () => useSyncExternalStore((l) => (listeners.add(l), () => { listeners.delete(l); }), () => state, () => state);
export const currentName = () => state.me;
export const phone = () => Device.modelName ?? (Platform.OS === 'web' ? 'Browser' : Platform.OS);
export const setMe = (me: string) => { say({ me }); AsyncStorage.setItem(ME, me).catch(() => {}); };
export const addCheck = (c: Check) => set((all) => [...all, c]);
export const changeCheck = (id: string, change: Partial<Check>) => set((all) => all.map((c) => (c.id === id ? { ...c, ...change } : c)));
export const removeChecks = (ids: string[]) => set((all) => all.filter((c) => !ids.includes(c.id)));

export async function shareChecks(checks: Check[], title: string) {
  const name = `Accuracy ${title} ${state.me}`.replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  await hand(`${name}.csv`, toCsv(checks), 'text/csv', 'public.comma-separated-values-text', 'Send the results');
}
/** Adds checks from a file made on another phone. Null if none was chosen. */
export async function openChecks(): Promise<number | null> {
  const text = await openText(['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain']);
  if (text === null) return null;
  const got = fromCsv(text);
  await loadChecks();
  const have = new Set(state.all.map((c) => c.id)), fresh = got.filter((c) => !have.has(c.id) && (have.add(c.id), true));
  if (fresh.length) await set((all) => [...all, ...fresh]);
  return fresh.length;
}
