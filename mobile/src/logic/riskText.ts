// All risk wording in one place, so the app always sounds calm and helpful.
// Rule: say "Take care" or "Stay alert here", never "danger".
import { RiskLevel, RouteBand } from '../types';
import { riskColors } from '../constants/theme';

export const LEVEL_TEXT: Record<RiskLevel, string> = {
  Low: 'Mostly safe',
  Medium: 'Stay alert',
  High: 'Take care',
  Critical: 'Take care',
};

export const BAND_TEXT: Record<RouteBand, string> = { safe: 'Mostly safe', alert: 'Stay alert here', care: 'Take care' };

// Route line colours: green, yellow, red (the theme's own risk colours).
export const BAND_COLOR: Record<RouteBand, string> = {
  safe: riskColors.Low.border,
  alert: riskColors.Medium.border,
  care: riskColors.Critical.border,
};

// "Kurla Police Station" -> "Kurla": the zone is the area around the station.
export const areaName = (zoneName: string) => zoneName.replace(/\s+Police Station$/i, '');

// Popup shown within 200 m of the middle of a High/Critical area (Map, Navigation, background check).
export function proximityAlertText(alert: { zoneName: string; distanceMeters: number }) {
  return {
    title: 'Take care around here',
    message: `You are near ${areaName(alert.zoneName)}. Stay on the main road, keep to well-lit places and keep your phone handy.`,
  };
}
