import Constants from 'expo-constants';
import React, { useEffect, useState } from 'react';
import { FlatList, Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backUp, canPair, lastBackup, mapsUnder, noteBackup, pairWith, restoreFromFile, restoreFromMac, savePdf, unpair, useMac } from '../keep';
import { refOf } from '../lib/levels';
import { filterMaps, Folder, foldersIn, outline, pathTo, within } from '../lib/library';
import type { MapDoc } from '../lib/types';
import { FINISH, stepName } from '../steps';
import { addFolder, fileAway, imageUri, loadMaps, moveFolder, removeFolder, removeMap, renameFolder, updateMap, useMaps } from '../store';
import { Button, colors, confirm, notify, Sheet } from '../ui';

/** What the pop-up at the bottom is doing, if it is open. */
type Panel =
  | { what: 'backup' }
  | { what: 'map'; id: string } // actions for one map
  | { what: 'folder'; id: string } // actions for one folder
  | { what: 'rename'; id: string; text: string } // a map or a folder
  | { what: 'move'; id: string } // a map or a folder
  | { what: 'new'; text: string; file?: string }; // a new folder here; `file` = map or folder to put in it

type Row = { folder: Folder } | { map: MapDoc };

/** Home page: folders (which can hold folders) and the maps in them, searchable by name. */
export function LibraryScreen(props: {
  folder: string | null;
  onFolder: (id: string | null) => void;
  onOpen: (id: string) => void;
  onAdd: () => void;
  onEdit: (id: string, step: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const { maps, folders, loaded, trouble } = useMaps();
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const here = folders.some((f) => f.id === props.folder) ? props.folder : null;
  const path = pathTo(folders, here), searching = !!query.trim();
  const rows: Row[] = [...(searching ? [] : foldersIn(folders, here).map((folder) => ({ folder }))), ...filterMaps(maps, folders, query, here).map((map) => ({ map }))];
  const id = panel && 'id' in panel ? panel.id : undefined, target = maps.find((m) => m.id === id), box = folders.find((f) => f.id === id);
  const count = (f: string) => { const all = within(folders, f); return maps.filter((m) => m.folder && all.has(m.folder)).length; };
  const plural = (n: number) => `${n} map${n === 1 ? '' : 's'}`;
  const close = () => setPanel(null);

  function put(what: string, into: string | null) {
    if (maps.some((m) => m.id === what)) updateMap(what, (m) => ({ ...m, folder: into ?? undefined, filed: 'user' })); // moved by hand: stays where it was put
    else moveFolder(what, into);
  }
  function create() {
    if (panel?.what !== 'new' || !panel.text.trim()) return;
    const made = addFolder(panel.text.trim(), panel.file ? null : here);
    if (panel.file) put(panel.file, made); else props.onFolder(made);
    close();
  }
  async function pdf(list: MapDoc[], title: string) {
    close();
    setBusy(true);
    await new Promise((r) => setTimeout(r, 60));
    try {
      await savePdf(list, title);
    } catch (e) {
      notify('Could not make the PDF', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  }

  const more = (label: string, press: () => void) => (
    <Pressable accessibilityLabel={`More for ${label}`} hitSlop={8} style={s.more} onPress={press}><Text style={s.moreText}>⋯</Text></Pressable>
  );
  const row = ({ item }: { item: Row }) => {
    if ('folder' in item) {
      const f = item.folder, inner = foldersIn(folders, f.id).length;
      return (
        <Pressable style={s.card} accessibilityLabel={`Open folder ${f.name}`} onPress={() => props.onFolder(f.id)}>
          <View style={s.folder}><View style={s.tab} /><View style={s.body} /></View>
          <View style={{ flex: 1 }}>
            <Text style={s.cardTitle} numberOfLines={2}>{f.name}</Text>
            <Text style={s.cardMeta}>{plural(count(f.id))}{inner ? ` · ${inner} folder${inner === 1 ? '' : 's'}` : ''}</Text>
          </View>
          {more(f.name, () => setPanel({ what: 'folder', id: f.id }))}
        </Pressable>
      );
    }
    const m = item.map, ready = !!refOf(m, maps), where = searching ? pathTo(folders, m.folder).map((f) => f.name).join(' › ') : '';
    return (
      <Pressable style={s.card} accessibilityLabel={m.making ? `Continue ${m.name}` : `Open ${m.name}`} onPress={() => props.onOpen(m.id)}>
        <Image source={{ uri: imageUri(m) }} style={s.thumb} resizeMode="cover" />
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle} numberOfLines={2}>{m.name}</Text>
          <Text style={s.cardMeta} numberOfLines={1}>{m.kind === 'floorplan' ? 'Indoor' : 'Outdoor'}{where ? ` · ${where}` : ''}</Text>
          <Text style={[s.cardMeta, { color: m.making ? colors.accent : ready ? colors.ok : colors.warn }]} numberOfLines={1}>
            {m.making ? `Unfinished. Tap for step ${m.making}: ${stepName(m.making)}` : ready ? 'Shows your position' : 'Not placed on the world yet'}
          </Text>
        </View>
        {more(m.name, () => setPanel({ what: 'map', id: m.id }))}
      </Pressable>
    );
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <View style={s.titleRow}>
          <Text style={s.title} numberOfLines={1}>{here ? path[path.length - 1].name : 'Maps'}</Text>
          <View style={{ flexDirection: 'row', gap: 18 }}>
            {here && <Pressable accessibilityRole="button" accessibilityLabel="Folder options" hitSlop={10} onPress={() => setPanel({ what: 'folder', id: here })}><Text style={s.edit}>Folder</Text></Pressable>}
            {!here && <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setPanel({ what: 'backup' })}><Text style={s.edit}>Backup</Text></Pressable>}
          </View>
        </View>
        {here && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ alignItems: 'center' }}>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => props.onFolder(null)}><Text style={s.crumb}>Maps</Text></Pressable>
            {path.map((f, i) => (
              <React.Fragment key={f.id}>
                <Text style={s.sep}>›</Text>
                {i < path.length - 1
                  ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => props.onFolder(f.id)}><Text style={s.crumb}>{f.name}</Text></Pressable>
                  : <Text style={[s.crumb, { color: colors.mute }]}>{f.name}</Text>}
              </React.Fragment>
            ))}
          </ScrollView>
        )}
        {trouble && (
          <View style={s.trouble}>
            <Text style={s.troubleText}>Your saved maps could not be read just now. They have not been deleted, and nothing will be saved over them. Anything you add before this is fixed will not be kept.</Text>
            <Button label="Try again" onPress={loadMaps} />
          </View>
        )}
        <TextInput
          style={s.search}
          value={query}
          onChangeText={setQuery}
          placeholder={here ? 'Search in this folder' : 'Search all maps by name'}
          placeholderTextColor={colors.mute}
          accessibilityLabel="Search maps by name"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => ('folder' in r ? `f${r.folder.id}` : r.map.id)}
        renderItem={row}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingTop: 6, gap: 10, paddingBottom: 24 }}
        ListFooterComponent={__DEV__ && Platform.OS !== 'web' && !here && !searching ? <FromComputer /> : undefined}
        ListEmptyComponent={
          loaded && !trouble ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{searching ? `No map called "${query.trim()}"` : here ? 'This folder is empty' : 'No maps yet'}</Text>
              <Text style={s.emptyText}>
                {searching
                  ? here ? 'Only this folder was searched. Go back to Maps to search them all.' : 'Check the spelling, or add it as a new map.'
                  : here
                    ? 'Add a map or a folder here, or move one in from its ⋯ menu.'
                    : 'Photograph a park sign or a floor plan, and Mapmaker will show you where you are on it.'}
              </Text>
            </View>
          ) : undefined
        }
      />

      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button label="+ Folder" onPress={() => setPanel({ what: 'new', text: '' })} />
        <Button label={busy ? 'Making the PDF…' : '+ Add a map'} kind="primary" disabled={busy} style={{ flex: 1 }} onPress={props.onAdd} />
      </View>

      {panel?.what === 'backup' && <BackupSheet count={maps.length} onClose={close} />}
      {panel?.what === 'map' && target && (
        <Sheet title={target.name} onClose={close}>
          {!target.making && <Button label="Save as PDF" onPress={() => void pdf([target], [...pathTo(folders, target.folder).slice(-1).map((f) => f.name), target.name].join(' - '))} />}
          <Button label="Rename" onPress={() => setPanel({ what: 'rename', id: target.id, text: target.name })} />
          <Button label="Move to a folder" onPress={() => setPanel({ what: 'move', id: target.id })} />
          {!target.making && <Button label="Building, floor and other details" onPress={() => { close(); props.onEdit(target.id, FINISH); }} />}
          {target.filed === 'user' && !target.making && (
            <Button label="Name and file it automatically" onPress={() => { updateMap(target.id, (m) => ({ ...m, filed: undefined })); fileAway(target.id); close(); }} />
          )}
          <Button label="Delete" kind="danger"
            onPress={() =>
              confirm('Delete this map?', `"${target.name}" and its pins and paths will be removed from this phone. Copies already in a backup or on your computer stay there.`, 'Delete', () => {
                removeMap(target.id);
                close();
              })
            } />
        </Sheet>
      )}
      {panel?.what === 'folder' && box && (
        <Sheet title={box.name} onClose={close}>
          <Button label={`Save as one PDF (${plural(mapsUnder(box.id).length)})`} disabled={!mapsUnder(box.id).length} onPress={() => void pdf(mapsUnder(box.id), box.name)} />
          <Button label="Rename" onPress={() => setPanel({ what: 'rename', id: box.id, text: box.name })} />
          <Button label="Move into another folder" onPress={() => setPanel({ what: 'move', id: box.id })} />
          <Button label="Delete folder" kind="danger"
            onPress={() =>
              confirm('Delete this folder?', 'What is in it is kept, and moves up to where the folder was.', 'Delete folder', () => {
                if (here === box.id) props.onFolder(box.parent ?? null);
                removeFolder(box.id);
                close();
              })
            } />
        </Sheet>
      )}
      {panel?.what === 'rename' && (target || box) && (
        <Sheet title={target ? 'Rename map' : 'Rename folder'} onClose={close}>
          <TextInput style={s.input} value={panel.text} autoFocus selectTextOnFocus accessibilityLabel={target ? 'Map name' : 'Folder name'}
            onChangeText={(text) => setPanel({ ...panel, text })} />
          <Button label="Save" kind="primary" disabled={!panel.text.trim()}
            onPress={() => {
              if (target) updateMap(target.id, (m) => ({ ...m, name: panel.text.trim(), filed: 'user' }));
              else renameFolder(panel.id, panel.text.trim());
              close();
            }} />
        </Sheet>
      )}
      {panel?.what === 'move' && (target || box) && (
        <Sheet title={`Move "${(target ?? box)!.name}"`} onClose={close}>
          <ScrollView style={{ maxHeight: 340, flexGrow: 0 }}>
            <Pressable accessibilityRole="button" style={s.place} onPress={() => { put(panel.id, null); close(); }}><Text style={s.placeText}>Maps (no folder)</Text></Pressable>
            {outline(folders, box?.id).map(({ folder: f, depth }) => {
              const now = (target ? target.folder : box?.parent) === f.id;
              return (
                <Pressable key={f.id} accessibilityRole="button" accessibilityState={{ selected: now }} style={[s.place, { paddingLeft: 14 + depth * 20 }]} onPress={() => { put(panel.id, f.id); close(); }}>
                  <Text style={[s.placeText, now && { color: colors.accent }]}>{f.name}{now ? ' ✓' : ''}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Button label="+ New folder" onPress={() => setPanel({ what: 'new', text: '', file: panel.id })} />
        </Sheet>
      )}
      {panel?.what === 'new' && (
        <Sheet title={here && !panel.file ? `New folder in ${path[path.length - 1].name}` : 'New folder'} onClose={close}>
          <TextInput style={s.input} value={panel.text} autoFocus placeholder="Folder name" placeholderTextColor={colors.mute}
            accessibilityLabel="Folder name" onChangeText={(text) => setPanel({ ...panel, text })} onSubmitEditing={create} />
          <Button label="Create folder" kind="primary" disabled={!panel.text.trim()} onPress={create} />
        </Sheet>
      )}
    </View>
  );
}

/** Copies of the maps kept outside the app, and getting them back. */
/** Shown only when the app is being served by the computer: that entry in Expo Go stops working when the computer does. */
function FromComputer() {
  const app = Constants.expoConfig, id = app?.extra?.eas?.projectId;
  if (!id) return null;
  const open = () => Linking.openURL(`exp://u.expo.dev/${id}?runtime-version=${app.version}&channel-name=main`)
    .catch((e) => notify('Could not open it', String((e as Error)?.message ?? e)));
  return (
    <View style={s.computer}>
      <Text style={s.cardMeta}>This copy runs from your computer: slower, and it cannot be opened when the computer is off. The published copy can, and has the same maps.</Text>
      <Button label="Open the published copy" onPress={open} />
    </View>
  );
}

function BackupSheet({ count, onClose }: { count: number; onClose: () => void }) {
  const mac = useMac();
  const [last, setLast] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
  const [pairing, setPairing] = useState<{ address: string; code: string } | null>(null);
  useEffect(() => { lastBackup().then(setLast).catch(() => {}); }, []);
  const maps = (n: number) => `${n} map${n === 1 ? '' : 's'}`;

  async function run(what: string, job: () => Promise<string | null>) {
    setBusy(what);
    try {
      const said = await job();
      if (said) notify('Done', said);
    } catch (e) {
      notify('That did not work', String((e as Error)?.message ?? e));
    } finally {
      setBusy('');
    }
  }

  return (
    <Sheet title="Backup" onClose={onClose}>
      <Text style={s.note}>
        Updating the app keeps your maps. Deleting Expo Go, or losing the phone, does not, so keep a backup file somewhere else.
        {last ? ` Last backup file: ${new Date(last).toLocaleString()}.` : ''}
      </Text>
      {mac.at !== 'off' && (
        <Text style={[s.note, { color: mac.at === 'failed' || mac.at === 'away' ? colors.warn : colors.ok }]}>
          {mac.at === 'saving' ? 'Copying to your computer…'
            : mac.at === 'away' ? 'Your computer does not answer. The maps follow when both are awake and on the same Wi-Fi, with Mapmaker open.'
            : mac.at === 'failed' ? 'Some maps are not on your computer yet. It tries again after the next change.'
              : `Copied to your computer by itself: ${maps(count)}.`}
        </Text>
      )}
      <Button label={busy === 'save' ? 'Preparing…' : `Save a backup file (${maps(count)})`} kind="primary" disabled={!count || !!busy}
        onPress={() => run('save', async () => {
          const { missing } = await backUp();
          const t = Date.now();
          await noteBackup(t);
          setLast(t);
          return missing.length ? `The picture could not be read for: ${missing.join(', ')}. The rest is in the file.` : null;
        })} />
      <Button label={busy === 'file' ? 'Restoring…' : 'Restore from a backup or PDF'} disabled={!!busy}
        onPress={() => run('file', async () => {
          const r = await restoreFromFile();
          if (!r) return null;
          return r.added || r.updated ? `${maps(r.added)} added, ${r.updated} updated. Nothing was removed.` : 'Everything in that file is already here.';
        })} />
      {canPair && !mac.paired && !pairing && <Button label="Sync with my computer" disabled={!!busy} onPress={() => setPairing({ address: '', code: '' })} />}
      {pairing && (
        <>
          <Text style={s.note}>On the computer, in the Mapmaker folder, run npm run sync. It shows an address and a code. Both have to be on the same Wi-Fi.</Text>
          <TextInput style={s.input} value={pairing.address} onChangeText={(address) => setPairing({ ...pairing, address })} placeholder="Address, such as 192.168.1.20" placeholderTextColor={colors.mute} autoCapitalize="none" autoCorrect={false} />
          <TextInput style={s.input} value={pairing.code} onChangeText={(code) => setPairing({ ...pairing, code })} placeholder="Code" placeholderTextColor={colors.mute} keyboardType="number-pad" />
          <Button label={busy === 'pair' ? 'Pairing…' : 'Pair'} kind="primary" disabled={!!busy || !pairing.address.trim() || pairing.code.replace(/\D/g, '').length !== 6}
            onPress={() => run('pair', async () => { await pairWith(pairing.address, pairing.code); setPairing(null); return 'From now on your maps are copied to that computer by themselves.'; })} />
        </>
      )}
      {mac.paired && <Button label="Stop syncing with my computer" disabled={!!busy} onPress={() => confirm('Stop syncing?', 'The copies on the computer stay.', 'Stop', () => run('unpair', async () => { await unpair(); return null; }))} />}
      {mac.only.length > 0 && (
        <Button label={busy === 'mac' ? 'Restoring…' : `Bring back ${maps(mac.only.length)} from your computer`} disabled={!!busy}
          onPress={() => confirm('Bring these back?', `${mac.only.map((m) => m.name).join(', ')}. Maps you deleted on the phone are included.`, 'Bring back',
            () => run('mac', async () => `${maps(await restoreFromMac(mac.only.map((m) => m.id)))} added.`))} />
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  note: { fontSize: 14, lineHeight: 20, color: colors.mute },
  trouble: { gap: 10, padding: 12, borderRadius: 10, backgroundColor: '#fff4e5' },
  troubleText: { fontSize: 14, lineHeight: 20, color: colors.warn },
  title: { flexShrink: 1, fontSize: 30, fontWeight: '700', color: colors.ink },
  crumb: { fontSize: 15, color: colors.accent, fontWeight: '600', paddingVertical: 4 },
  sep: { fontSize: 15, color: colors.mute, paddingHorizontal: 7 },
  folder: { width: 76, height: 58, justifyContent: 'flex-end' },
  tab: { width: 28, height: 9, marginLeft: 8, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: '#8ab4f8' },
  body: { marginHorizontal: 8, height: 42, borderRadius: 6, borderTopLeftRadius: 0, backgroundColor: '#aecbfa' },
  place: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  placeText: { fontSize: 16, color: colors.ink },
  search: {
    minHeight: 44, borderRadius: 10, paddingHorizontal: 14, fontSize: 16, color: colors.ink,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  edit: { fontSize: 14, color: colors.accent, fontWeight: '600', paddingVertical: 4 },
  computer: { gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, marginTop: 14 },
  empty: { paddingVertical: 48, paddingHorizontal: 24, alignItems: 'center' },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 21, color: colors.mute, textAlign: 'center', marginTop: 6 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  thumb: { width: 76, height: 76, borderRadius: 8, backgroundColor: colors.line },
  cardTitle: { fontSize: 16, fontWeight: '600', color: colors.ink },
  cardMeta: { fontSize: 13, color: colors.mute, marginTop: 3 },
  more: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 22, color: colors.mute },
  footer: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  input: {
    minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12,
    fontSize: 16, color: colors.ink,
  },
});
