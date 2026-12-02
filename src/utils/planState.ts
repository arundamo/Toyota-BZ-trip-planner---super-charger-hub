import type { LatLng } from "../types";

/** The places a computed route (and its stations) belongs to. */
export interface PlannedTrip {
  originInput: string;
  destInput: string;
  originCoords: LatLng | null;
  destCoords: LatLng | null;
}

function sameCoords(a: LatLng | null, b: LatLng | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;
}

/**
 * True when the From/To fields no longer match the places the current route was planned for.
 * While this is true the old route, stations and numbers must not be shown, because they
 * would describe a different trip.
 */
export function isPlanStale(
  planned: PlannedTrip | null,
  originInput: string,
  destInput: string,
  originCoords: LatLng | null,
  destCoords: LatLng | null
): boolean {
  if (!planned) return false;
  return (
    originInput.trim() !== planned.originInput.trim() ||
    destInput.trim() !== planned.destInput.trim() ||
    !sameCoords(originCoords, planned.originCoords) ||
    !sameCoords(destCoords, planned.destCoords)
  );
}
