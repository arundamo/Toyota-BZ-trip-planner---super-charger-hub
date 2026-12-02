import { LatLng } from "../types";
import { simplifyPolyline } from "../utils/routeGeometry";

/**
 * Real driving routes. Provider: OpenRouteService (driving-car).
 * Kept behind this small interface so it can be swapped (e.g. Google Routes) later.
 */

export interface DrivingRoute {
  /** Route geometry, simplified for transport (<= 1500 points). */
  coordinates: LatLng[];
  distanceMiles: number;
  durationMinutes: number;
  provider: "openrouteservice";
}

export class RoutingError extends Error {
  constructor(message: string, public readonly code: "not_configured" | "no_route" | "unavailable") {
    super(message);
  }
}

const METERS_PER_MILE = 1609.344;
const MAX_TRANSPORT_POINTS = 1500;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;
const SNAP_RADIUS_METERS = 5000;

const routeCache = new Map<string, { at: number; route: DrivingRoute }>();

function readKey(name: string, placeholder: string): string | null {
  const raw = (process.env[name] || "").trim().replace(/^["']|["']$/g, "");
  return raw && raw !== placeholder ? raw : null;
}

export function isRoutingConfigured(): boolean {
  return Boolean(readKey("ORS_API_KEY", "MY_ORS_API_KEY"));
}

function cacheKey(o: LatLng, d: LatLng): string {
  return [o.lat, o.lng, d.lat, d.lng].map(v => v.toFixed(3)).join(",");
}

async function requestOrs(apiKey: string, origin: LatLng, dest: LatLng): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    // api.openrouteservice.org was retired on 2026-11-24 (HTTP 410); HeiGIT moved ORS to api.heigit.org.
    return await fetch("https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: apiKey,
        "Content-Type": "application/json",
        Accept: "application/geo+json, application/json"
      },
      body: JSON.stringify({
        coordinates: [
          [origin.lng, origin.lat],
          [dest.lng, dest.lat]
        ],
        // Snap each point to the nearest drivable road within 5 km. The ORS default is 350 m,
        // which fails for places like airports, malls or a GPS fix in a parking lot.
        radiuses: [SNAP_RADIUS_METERS, SNAP_RADIUS_METERS],
        instructions: false
      })
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function getDrivingRoute(origin: LatLng, dest: LatLng): Promise<DrivingRoute> {
  const apiKey = readKey("ORS_API_KEY", "MY_ORS_API_KEY");
  if (!apiKey) {
    throw new RoutingError("Routing is not configured (ORS_API_KEY missing).", "not_configured");
  }

  const key = cacheKey(origin, dest);
  const cached = routeCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.route;
  }

  let response: Response | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      response = await requestOrs(apiKey, origin, dest);
    } catch {
      response = null;
    }
    const retryable = !response || response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 2) break;
    await new Promise(r => setTimeout(r, 700));
  }

  if (!response) {
    throw new RoutingError("Routing service did not respond.", "unavailable");
  }
  if (!response.ok) {
    const bodyText = await response.text().catch(() => "");
    let orsCode: number | undefined;
    let orsMessage = "";
    try {
      const parsed = JSON.parse(bodyText);
      orsCode = Number(parsed?.error?.code) || undefined;
      orsMessage = String(parsed?.error?.message || parsed?.error || "");
    } catch {
      orsMessage = bodyText.slice(0, 300);
    }
    console.warn(`[routing] OpenRouteService HTTP ${response.status} code=${orsCode ?? "-"}: ${orsMessage}`);

    // ORS error codes: 2004 = route longer than the allowed limit, 2009/2010 = no route / point not near a road.
    if (orsCode === 2004) {
      throw new RoutingError("This trip is longer than the routing service allows. Try splitting it into shorter legs.", "no_route");
    }
    if (orsCode === 2009 || orsCode === 2010 || response.status === 404) {
      throw new RoutingError("No drivable route was found between these places.", "no_route");
    }
    // 401/403 = bad or exhausted key, 400 = bad request, 429/5xx = busy: all "unavailable", never "no route".
    throw new RoutingError(`Routing service error (HTTP ${response.status}).`, "unavailable");
  }

  const data: any = await response.json();
  const feature = data?.features?.[0];
  const rawCoords: unknown = feature?.geometry?.coordinates;
  const summary = feature?.properties?.summary;
  if (!Array.isArray(rawCoords) || rawCoords.length < 2 || typeof summary?.distance !== "number") {
    throw new RoutingError("No drivable route was found between these places.", "no_route");
  }

  const fullPath: LatLng[] = (rawCoords as number[][])
    .filter(c => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map(c => ({ lat: c[1], lng: c[0] }));

  const route: DrivingRoute = {
    coordinates: simplifyPolyline(fullPath, MAX_TRANSPORT_POINTS),
    distanceMiles: summary.distance / METERS_PER_MILE,
    durationMinutes: (summary.duration || 0) / 60,
    provider: "openrouteservice"
  };

  if (routeCache.size >= CACHE_MAX) {
    const oldest = routeCache.keys().next().value;
    if (oldest !== undefined) routeCache.delete(oldest);
  }
  routeCache.set(key, { at: Date.now(), route });
  return route;
}
