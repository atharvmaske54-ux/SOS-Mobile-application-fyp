import { SafeSpot } from '../types';
import data from '../data/safe_spots.json';

// Police stations and hospitals in the whole of Mumbai (OpenStreetMap data, built by
// backend/scripts/buildSafeSpots.js). Kept inside the app, so the map needs no server for them.
export const SAFE_SPOTS = data.spots as SafeSpot[];
