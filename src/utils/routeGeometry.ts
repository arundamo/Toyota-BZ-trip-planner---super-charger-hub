import { LatLng } from '../types';

/**
 * Pure geometry helpers shared by the server (station search) and the
 * client/server plan engine. No network access, no randomness.
 */

const EARTH_RADIUS_MILES = 3958.8;

/** Great-circle distance in miles (no road factor). */
export function haversineMiles(a: LatLng, b: LatLng): number {
  if (a.lat === b.lat && a.lng === b.lng) return 0;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_MILES * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Perpendicular distance from p to segment a-b in an equirectangular projection (degrees, lng scaled by cos(lat)). */
function perpendicularDistanceDeg(p: LatLng, a: LatLng, b: LatLng): number {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const ax = a.lng * k, ay = a.lat;
  const bx = b.lng * k, by = b.lat;
  const px = p.lng * k, py = p.lat;
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Iterative Douglas-Peucker with the given tolerance in degrees. Keeps first and last points. */
function douglasPeucker(points: LatLng[], toleranceDeg: number): LatLng[] {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let maxDist = 0;
    let index = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceDeg(points[i], points[start], points[end]);
      if (d > maxDist) {
        maxDist = d;
        index = i;
      }
    }
    if (index !== -1 && maxDist > toleranceDeg) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * Simplifies a polyline to at most maxPoints, increasing the tolerance until it fits.
 */
export function simplifyPolyline(points: LatLng[], maxPoints: number): LatLng[] {
  if (points.length <= maxPoints) return points.slice();
  let tolerance = 0.0005; // ~50 m
  let result = douglasPeucker(points, tolerance);
  let guard = 0;
  while (result.length > maxPoints && guard < 30) {
    tolerance *= 1.6;
    result = douglasPeucker(points, tolerance);
    guard++;
  }
  return result;
}

/** WKT LINESTRING in "lng lat" order, as the NREL/NLR nearby-route API expects. */
export function toWktLineString(points: LatLng[]): string {
  return `LINESTRING(${points.map(p => `${p.lng.toFixed(5)} ${p.lat.toFixed(5)}`).join(', ')})`;
}

export interface RouteGeometryIndex {
  points: LatLng[];
  /** Cumulative road miles at each point, scaled so the last value equals totalMiles. */
  cumulativeMiles: number[];
  totalMiles: number;
}

/**
 * Builds a lookup structure for "how far along the route is this point?".
 * totalMiles should be the routing provider's road distance; the polyline
 * lengths are scaled to it so simplification doesn't shorten the trip.
 */
export function buildRouteIndex(points: LatLng[], totalMiles: number): RouteGeometryIndex {
  const raw: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    raw.push(raw[i - 1] + haversineMiles(points[i - 1], points[i]));
  }
  const polyLength = raw[raw.length - 1] || 1;
  const scale = totalMiles > 0 ? totalMiles / polyLength : 1;
  return {
    points,
    cumulativeMiles: raw.map(m => m * scale),
    totalMiles: totalMiles > 0 ? totalMiles : polyLength
  };
}

export interface RouteProjection {
  /** Road miles from the start of the route to the closest point on it. */
  alongMiles: number;
  /** Straight-line miles from the point to the route. */
  offRouteMiles: number;
}

/** Projects a point onto the route polyline. */
export function projectOntoRoute(index: RouteGeometryIndex, p: LatLng): RouteProjection {
  const { points, cumulativeMiles } = index;
  if (points.length === 0) return { alongMiles: 0, offRouteMiles: Infinity };
  if (points.length === 1) return { alongMiles: 0, offRouteMiles: haversineMiles(points[0], p) };

  const k = Math.cos((p.lat * Math.PI) / 180);
  let best = { alongMiles: 0, offRouteMiles: Infinity };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const ax = a.lng * k, ay = a.lat;
    const dx = b.lng * k - ax, dy = b.lat - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.lng * k - ax) * dx + (p.lat - ay) * dy) / lenSq));
    const closest: LatLng = { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) };
    const off = haversineMiles(closest, p);
    if (off < best.offRouteMiles) {
      const segMiles = cumulativeMiles[i + 1] - cumulativeMiles[i];
      best = { alongMiles: cumulativeMiles[i] + t * segMiles, offRouteMiles: off };
    }
  }
  return best;
}

export interface RouteGap {
  fromMile: number;
  toMile: number;
  lengthMiles: number;
  fromLabel: string;
  toLabel: string;
}

export interface GapLimits {
  /** Max miles from the origin to the first charger (starting battery down to the safety floor). */
  firstLegMiles: number;
  /** Max miles between two chargers (max charge down to the safety floor). */
  middleLegMiles: number;
  /** Max miles from the last charger to the destination (max charge down to the arrival floor). */
  lastLegMiles: number;
}

/**
 * Finds stretches of the route that can't be driven on one charge because
 * there's no compatible charger. stops must be sorted by alongMiles.
 */
export function findChargingGaps(
  totalMiles: number,
  stops: Array<{ alongMiles: number; label: string }>,
  limits: GapLimits,
  originLabel: string,
  destinationLabel: string
): RouteGap[] {
  const gaps: RouteGap[] = [];
  const checkpoints = [
    { alongMiles: 0, label: originLabel },
    ...stops,
    { alongMiles: totalMiles, label: destinationLabel }
  ];
  for (let i = 0; i < checkpoints.length - 1; i++) {
    const len = checkpoints[i + 1].alongMiles - checkpoints[i].alongMiles;
    const isFirst = i === 0;
    const isLast = i === checkpoints.length - 2;
    // A direct trip (no chargers at all) is limited by the starting battery.
    const limit = isFirst
      ? limits.firstLegMiles
      : isLast
        ? limits.lastLegMiles
        : limits.middleLegMiles;
    if (len > limit) {
      gaps.push({
        fromMile: Math.round(checkpoints[i].alongMiles),
        toMile: Math.round(checkpoints[i + 1].alongMiles),
        lengthMiles: Math.round(len),
        fromLabel: checkpoints[i].label,
        toLabel: checkpoints[i + 1].label
      });
    }
  }
  return gaps;
}
