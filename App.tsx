import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Engine } from './src/engine';
import { keepOnMac } from './src/keep';
import { AddMapScreen } from './src/screens/AddMapScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { MakeScreen } from './src/screens/MakeScreen';
import { Arrival, MapScreen } from './src/screens/MapScreen';
import { PLACE } from './src/steps';
import { loadMaps, useMaps } from './src/store';

type View =
  | { at: 'library' }
  | { at: 'add' } // step 1 of a new map
  | { at: 'make'; id: string; step?: number } // the steps after that, or changing a finished map
  | { at: 'map'; id: string; arrive?: Arrival }; // using a map

/** A handful of screens, so plain state stands in for a navigation library. */
export default function App() {
  const [view, setView] = useState<View>({ at: 'library' });
  const [folder, setFolder] = useState<string | null>(null); // kept here so it survives a visit to a map
  const { maps } = useMaps();
  const open = 'id' in view ? maps.find((m) => m.id === view.id) : undefined;
  const home = () => setView({ at: 'library' });
  /** An unfinished map opens where its making was left. */
  const show = (id: string) => setView(maps.find((m) => m.id === id)?.making ? { at: 'make', id } : { at: 'map', id });

  useEffect(() => {
    loadMaps();
    return keepOnMac();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {view.at === 'map' && open ? (
        <MapScreen key={open.id} map={open} job="use" arrive={view.arrive} onBack={home} onEdit={() => setView({ at: 'make', id: open.id, step: PLACE })}
          onSwitch={(id, arrive) => setView({ at: 'map', id, arrive })} />
      ) : view.at === 'make' && open ? (
        <MakeScreen key={`${open.id}-${view.step ?? ''}`} map={open} step={view.step} onMap={(id, step) => setView({ at: 'make', id, step })} onOpen={(id) => setView({ at: 'map', id })}
          onAdd={() => setView({ at: 'add' })} onHome={home} />
      ) : view.at === 'add' ? (
        <AddMapScreen folder={folder ?? undefined} onAdded={(id) => setView({ at: 'make', id })} onCancel={home} />
      ) : (
        <LibraryScreen folder={folder} onFolder={setFolder} onAdd={() => setView({ at: 'add' })} onOpen={show} onEdit={(id, step) => setView({ at: 'make', id, step })} />
      )}
      <Engine />
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
