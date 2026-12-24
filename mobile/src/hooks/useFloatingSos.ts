import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import * as floatingSos from '../services/floatingSosService';

// Current state of the bubble and its permissions. Re-checked whenever the user comes back to the
// app (e.g. from the "Display over other apps" page). It only reads; it never asks for anything.
export function useFloatingSos() {
  const [state, setState] = useState(floatingSos.getState);
  const [permissions, setPermissions] = useState<floatingSos.FloatingPermissions | null>(null);

  const refresh = useCallback(async () => {
    if (!floatingSos.isSupported) return;
    const next = await floatingSos.getPermissions();
    setPermissions(next);
    setState(floatingSos.getState());
  }, []);

  useEffect(() => {
    // refresh only sets state after awaiting, so this cannot loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const appState = AppState.addEventListener('change', s => s === 'active' && void refresh());
    const stopListening = floatingSos.onStateChange(() => void refresh());
    return () => {
      appState.remove();
      stopListening();
    };
  }, [refresh]);

  return { state, permissions, refresh, ready: permissions !== null && floatingSos.hasRequired(permissions) };
}
