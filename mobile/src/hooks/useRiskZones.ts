import { useCallback, useEffect, useState } from 'react';
import { RiskZone } from '../types';
import { getRiskZones } from '../services/riskZonesService';

type State =
  | { status: 'loading'; zones: RiskZone[] }
  | { status: 'ready'; zones: RiskZone[]; stale: boolean }
  | { status: 'error'; zones: RiskZone[]; error: string };

// Risk zones for the map and the Home badge, with loading / error / offline (stale) states.
export function useRiskZones() {
  const [state, setState] = useState<State>({ status: 'loading', zones: [] });

  const load = useCallback((force = false) => {
    getRiskZones(force).then(result =>
      setState(result.ok ? { status: 'ready', zones: result.data, stale: !!result.stale } : { status: 'error', zones: [], error: result.error })
    );
  }, []);

  const retry = useCallback(() => {
    setState(s => ({ status: 'loading', zones: s.zones }));
    load(true);
  }, [load]);

  useEffect(() => {
    load();
  }, [load]);

  return { ...state, retry };
}
