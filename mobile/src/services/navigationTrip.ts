import { Place, SafeRoute, TravelMode } from '../types';

// The trip the Navigation screen should follow. The Map screen sets it just before opening
// Navigation. (A route has hundreds of points, too many to pass as a screen URL parameter.)
export type NavigationTrip = {
  route: SafeRoute;
  destination: Place;
  mode: TravelMode;
};

let activeTrip: NavigationTrip | null = null;

export const setNavigationTrip = (trip: NavigationTrip) => {
  activeTrip = trip;
};

export const getNavigationTrip = () => activeTrip;

export const clearNavigationTrip = () => {
  activeTrip = null;
};
