import React, { useEffect, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backUp, lastBackup, noteBackup, restoreFromFile, restoreFromMac, useMac } from '../keep';
import { refOf } from '../lib/levels';
import { filterMaps } from '../lib/library';
import type { MapDoc } from '../lib/types';
import { addFolder, imageUri, loadMaps, removeFolder, removeMap, renameFolder, updateMap, useMaps } from '../store';
import { Button, colors, confirm, FolderChips, notify, Sheet } from '../ui';

/** What the pop-up at the bottom is doing, if it is open. */
type Panel =
  | { what: 'backup' }
  | { what: 'map'; id: string } // actions for one map
  | { what: 'rename'; id: string; text: string }
  | { what: 'move'; id: string }
  | { what: 'folder'; id?: string; text: string; file?: string }; // new (no id) or edit; `file` = map to put in it

/** Home page: every saved map, searchable by name and grouped into the user's own folders. */
export function LibraryScreen(props: {
  folder: string | null;
  onFolder: (id: string | null) => void;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { maps, folders, loaded, trouble } = useMaps();
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const folder = folders.some((f) => f.id === props.folder) ? props.folder : null;
  const shown = filterMaps(maps, folders, query, folder);
  const target = panel && 'id' in panel ? maps.find((m) => m.id === panel.id) : undefined;
  const folderName = (id?: string) => folders.find((f) => f.id === id)?.name;

  function saveFolder() {
    if (panel?.what !== 'folder' || !panel.text.trim()) return;
    if (panel.id) renameFolder(panel.id, panel.text.trim());
    else {
      const id = addFolder(panel.text.trim());
      if (panel.file) updateMap(panel.file, (m) => ({ ...m, folder: id }));
      else props.onFolder(id);
    }
    setPanel(null);
  }

  const card = ({ item }: { item: MapDoc }) => {
    const ready = !!refOf(item, maps);
    return (
      <Pressable style={s.card} accessibilityLabel={`Open ${item.name}`} onPress={() => props.onOpen(item.id)}>
        <Image source={{ uri: imageUri(item) }} style={s.thumb} resizeMode="cover" />
        <View style={{ flex: 1 }}>
          <Text style={s.cardTitle} numberOfLines={2}>{item.name}</Text>
          <Text style={s.cardMeta} numberOfLines={1}>
            {item.kind === 'floorplan' ? 'Indoor' : 'Outdoor'}
            {folder === null && folderName(item.folder) ? ` · ${folderName(item.folder)}` : ''}
          </Text>
          <Text style={[s.cardMeta, { color: ready ? colors.ok : colors.warn }]}>
            {ready ? 'Shows your position' : 'Not placed on the world yet'}
          </Text>
        </View>
        <Pressable accessibilityLabel={`More for ${item.name}`} hitSlop={8} style={s.more} onPress={() => setPanel({ what: 'map', id: item.id })}>
          <Text style={s.moreText}>⋯</Text>
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <View style={s.titleRow}>
          <Text style={s.title}>Maps</Text>
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setPanel({ what: 'backup' })}>
            <Text style={s.edit}>Backup</Text>
          </Pressable>
        </View>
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
          placeholder="Search by name"
          placeholderTextColor={colors.mute}
          accessibilityLabel="Search maps by name"
          autoCorrect={false}
          clearButtonMode="while-editing"
          returnKeyType="search"
        />
      </View>
      <FolderChips folders={folders} value={folder} noneLabel="All" onChange={props.onFolder} inset={16}
        onNew={() => setPanel({ what: 'folder', text: '' })} />

      <FlatList
        data={shown}
        keyExtractor={(m) => m.id}
        renderItem={card}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 24 }}
        ListHeaderComponent={
          folder && !query ? (
            <Pressable onPress={() => setPanel({ what: 'folder', id: folder, text: folderName(folder) ?? '' })}>
              <Text style={s.edit}>Rename or delete this folder</Text>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          loaded ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>{query ? `No map called "${query.trim()}"` : folder ? 'This folder is empty' : 'No maps yet'}</Text>
              <Text style={s.emptyText}>
                {query
                  ? folder ? 'Only this folder was searched. Choose All to search every map.' : 'Check the spelling, or add it as a new map.'
                  : folder
                    ? 'Add a map here, or move one in from its ⋯ menu.'
                    : 'Photograph a park sign or a floor plan, and Mapmaker will show you where you are on it.'}
              </Text>
            </View>
          ) : undefined
        }
      />

      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button label="+ Add a map" kind="primary" onPress={props.onAdd} />
      </View>

      {panel?.what === 'backup' && <BackupSheet count={maps.length} onClose={() => setPanel(null)} />}
      {panel?.what === 'map' && target && (
        <Sheet title={target.name} onClose={() => setPanel(null)}>
          <Button label="Rename" onPress={() => setPanel({ what: 'rename', id: target.id, text: target.name })} />
          <Button label="Move to a folder" onPress={() => setPanel({ what: 'move', id: target.id })} />
          <Button label="Delete" kind="danger"
            onPress={() =>
              confirm('Delete this map?', `"${target.name}" and its pins and paths will be removed from this phone. Copies already in a backup or on your computer stay there.`, 'Delete', () => {
                removeMap(target.id);
                setPanel(null);
              })
            } />
        </Sheet>
      )}
      {panel?.what === 'rename' && target && (
        <Sheet title="Rename map" onClose={() => setPanel(null)}>
          <TextInput style={s.input} value={panel.text} autoFocus selectTextOnFocus accessibilityLabel="Map name"
            onChangeText={(text) => setPanel({ ...panel, text })} />
          <Button label="Save" kind="primary" disabled={!panel.text.trim()}
            onPress={() => { updateMap(target.id, (m) => ({ ...m, name: panel.text.trim() })); setPanel(null); }} />
        </Sheet>
      )}
      {panel?.what === 'move' && target && (
        <Sheet title={`Move "${target.name}"`} onClose={() => setPanel(null)}>
          {folders.map((f) => (
            <Button key={f.id} label={target.folder === f.id ? `${f.name} ✓` : f.name}
              onPress={() => { updateMap(target.id, (m) => ({ ...m, folder: f.id })); setPanel(null); }} />
          ))}
          {target.folder && (
            <Button label="No folder" onPress={() => { updateMap(target.id, (m) => ({ ...m, folder: undefined })); setPanel(null); }} />
          )}
          <Button label="+ New folder" onPress={() => setPanel({ what: 'folder', text: '', file: target.id })} />
        </Sheet>
      )}
      {panel?.what === 'folder' && (
        <Sheet title={panel.id ? 'Edit folder' : 'New folder'} onClose={() => setPanel(null)}>
          <TextInput style={s.input} value={panel.text} autoFocus selectTextOnFocus placeholder="Folder name" placeholderTextColor={colors.mute}
            accessibilityLabel="Folder name" onChangeText={(text) => setPanel({ ...panel, text })} onSubmitEditing={saveFolder} />
          <Button label={panel.id ? 'Save' : 'Create folder'} kind="primary" disabled={!panel.text.trim()} onPress={saveFolder} />
          {panel.id && (
            <Button label="Delete folder" kind="danger"
              onPress={() =>
                confirm('Delete this folder?', 'The maps in it are kept and moved out of the folder.', 'Delete folder', () => {
                  removeFolder(panel.id!);
                  props.onFolder(null);
                  setPanel(null);
                })
              } />
          )}
        </Sheet>
      )}
    </View>
  );
}

/** Copies of the maps kept outside the app, and getting them back. */
function BackupSheet({ count, onClose }: { count: number; onClose: () => void }) {
  const mac = useMac();
  const [last, setLast] = useState<number | null>(null);
  const [busy, setBusy] = useState('');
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
        <Text style={[s.note, { color: mac.at === 'failed' ? colors.warn : colors.ok }]}>
          {mac.at === 'saving' ? 'Copying to your computer…'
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
      <Button label={busy === 'file' ? 'Restoring…' : 'Restore from a backup file'} disabled={!!busy}
        onPress={() => run('file', async () => {
          const r = await restoreFromFile();
          if (!r) return null;
          return r.added || r.updated ? `${maps(r.added)} added, ${r.updated} updated. Nothing was removed.` : 'Everything in that file is already here.';
        })} />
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
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  note: { fontSize: 14, lineHeight: 20, color: colors.mute },
  trouble: { gap: 10, padding: 12, borderRadius: 10, backgroundColor: '#fff4e5' },
  troubleText: { fontSize: 14, lineHeight: 20, color: colors.warn },
  title: { fontSize: 30, fontWeight: '700', color: colors.ink },
  search: {
    minHeight: 44, borderRadius: 10, paddingHorizontal: 14, fontSize: 16, color: colors.ink,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line,
  },
  edit: { fontSize: 14, color: colors.accent, fontWeight: '600', paddingVertical: 4 },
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
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.card },
  input: {
    minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 12,
    fontSize: 16, color: colors.ink,
  },
});
