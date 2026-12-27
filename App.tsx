import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LibraryScreen } from './src/screens/LibraryScreen';
import { MapScreen } from './src/screens/MapScreen';
import { loadMaps, useMaps } from './src/store';

/** Two screens only (map list, one map), so plain state stands in for a navigation library. */
export default function App() {
  const [openId, setOpenId] = useState<string | null>(null);
  const { maps } = useMaps();
  const open = maps.find((m) => m.id === openId);

  useEffect(() => {
    loadMaps();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {open ? <MapScreen map={open} onBack={() => setOpenId(null)} /> : <LibraryScreen onOpen={setOpenId} />}
    </SafeAreaProvider>
  );
}
