import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AddMapScreen } from './src/screens/AddMapScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { Arrival, MapScreen } from './src/screens/MapScreen';
import { keepOnMac } from './src/keep';
import { loadMaps, useMaps } from './src/store';

/** Three screens (library, add a map, one map), so plain state stands in for a navigation library. */
export default function App() {
  const [view, setView] = useState<{ at: 'library' } | { at: 'add' } | { at: 'map'; id: string; fresh: boolean; arrive?: Arrival }>({ at: 'library' });
  const [folder, setFolder] = useState<string | null>(null); // kept here so it survives a visit to a map
  const { maps } = useMaps();
  const open = view.at === 'map' ? maps.find((m) => m.id === view.id) : undefined;
  const home = () => setView({ at: 'library' });

  useEffect(() => {
    loadMaps();
    return keepOnMac();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {view.at === 'map' && open ? (
        <MapScreen key={open.id} map={open} fresh={view.fresh} arrive={view.arrive} onBack={home}
          onSwitch={(id, arrive) => setView({ at: 'map', id, fresh: false, arrive })} />
      ) : view.at === 'add' ? (
        <AddMapScreen folder={folder ?? undefined} onDone={(id) => setView({ at: 'map', id, fresh: true })} onCancel={home} />
      ) : (
        <LibraryScreen folder={folder} onFolder={setFolder} onAdd={() => setView({ at: 'add' })}
          onOpen={(id) => setView({ at: 'map', id, fresh: false })} />
      )}
    </SafeAreaProvider>
  );
}
