import { ChargingStation, LatLng } from "../types";
import {
  buildRouteIndex,
  projectOntoRoute,
  simplifyPolyline,
  toWktLineString
} from "../utils/routeGeometry";
import type { DrivingRoute } from "./routingService";

/**
 * Real Tesla Superchargers along a route, from the NREL / NLR Alternative Fuel
 * Stations API (US + Canada). Never generates or invents stations.
 *
 * NOTE: the API moved from developer.nrel.gov to developer.nlr.gov (2026).
 */

const NLR_NEARBY_ROUTE_URL = "https://developer.nlr.gov/api/alt-fuel-stations/v1/nearby-route.json";
const SEARCH_RADIUS_MILES = 5;
const MAX_ROUTE_POINTS_FOR_QUERY = 300;
/** V3/V4 only. Older V2 sites (<=150 kW) generally don't serve non-Tesla EVs. */
const MIN_POWER_KW = 250;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

export class StationDataError extends Error {
  constructor(message: string, public readonly code: "not_configured" | "unavailable") {
    super(message);
  }
}

const stationCache = new Map<string, { at: number; stations: ChargingStation[] }>();

function readNrelKey(): string | null {
  const raw = (process.env.NREL_API_KEY || "").trim().replace(/^["']|["']$/g, "");
  return raw && raw !== "MY_NREL_API_KEY" ? raw : null;
}

export function isStationDataConfigured(): boolean {
  return Boolean(readNrelKey());
}

function routeCacheKey(route: DrivingRoute): string {
  const a = route.coordinates[0];
  const b = route.coordinates[route.coordinates.length - 1];
  return [a.lat, a.lng, b.lat, b.lng].map(v => v.toFixed(3)).join(",") + `|${Math.round(route.distanceMiles)}`;
}

function maxConnectorPowerKw(raw: any): number | null {
  const units = Array.isArray(raw?.ev_charging_units) ? raw.ev_charging_units : [];
  let max = 0;
  for (const unit of units) {
    const connectors = unit?.connectors;
    const list = Array.isArray(connectors) ? connectors : connectors && typeof connectors === "object" ? Object.values(connectors) : [];
    for (const c of list as any[]) {
      const kw = Number(c?.power_kw);
      if (Number.isFinite(kw) && kw > max) max = kw;
    }
  }
  return max > 0 ? max : null;
}

export type NonTeslaAccess = "open" | "unknown" | "tesla-only";

/**
 * Reads NREL's note on whether non-Tesla cars can use a Tesla site.
 * NREL puts it in `access_days_time`, e.g. "24 hours daily. NACS partner enabled.",
 * "24 hours daily. Open to all vehicles." or "24 hours daily. Open to Teslas only."
 * A CCS (J1772COMBO) connector means a Magic Dock site, which is open to everyone.
 */
export function classifyNonTeslaAccess(raw: any): NonTeslaAccess {
  const note = typeof raw?.access_days_time === "string" ? raw.access_days_time.toLowerCase() : "";
  const connectors: unknown[] = Array.isArray(raw?.ev_connector_types) ? raw.ev_connector_types : [];
  if (/teslas? only|tesla vehicles only/.test(note)) return "tesla-only";
  if (/nacs partner|open to all|non-tesla/.test(note)) return "open";
  if (connectors.some(c => typeof c === "string" && c.toUpperCase() === "J1772COMBO")) return "open";
  return "unknown";
}

/** Hours text without the access note ("24 hours daily. NACS partner enabled." -> "24 hours daily"). */
function cleanHours(raw: any): string | null {
  if (typeof raw?.access_days_time !== "string") return null;
  const cleaned = raw.access_days_time
    .replace(/\s*(NACS partner enabled|Open to all vehicles|Open to Teslas? only)\.?/gi, "")
    .trim()
    .replace(/\.$/, "")
    .trim();
  return cleaned || null;
}

export function toChargingStation(raw: any): ChargingStation | null {
  const lat = Number(raw?.latitude);
  const lng = Number(raw?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const speedKw = maxConnectorPowerKw(raw) ?? MIN_POWER_KW;
  const addressParts = [raw?.street_address, raw?.city, [raw?.state, raw?.zip].filter(Boolean).join(" ")]
    .map((p: any) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean);
  const city = typeof raw?.city === "string" && raw.city.trim() ? raw.city.trim() : "";
  const rawName = typeof raw?.station_name === "string" ? raw.station_name.trim() : "";
  // NREL often names Tesla sites just "Tesla Supercharger"; add the city so stops are recognisable.
  const meaningful = rawName.replace(/tesla|supercharger|[-–,]/gi, "").trim();
  const stationName = meaningful ? rawName : `Tesla Supercharger - ${city || "Unknown location"}`;

  return {
    id: `nrel-${raw?.id}`,
    name: /supercharger/i.test(stationName) ? stationName : `Tesla Supercharger - ${stationName}`,
    city: city || null,
    address: addressParts.join(", "),
    position: { lat, lng },
    speedKw,
    chargerType: speedKw >= 325 ? "V4 Supercharger" : "V3 Supercharger",
    // Plug & Charge depends on the vehicle, not the site; the planner checks the vehicle flag.
    plugAndCharge: true,
    connectorType: "NACS",
    totalStalls: Number(raw?.ev_dc_fast_num) || 0,
    detourTimeMinutes: 0,
    pricingText: typeof raw?.ev_pricing === "string" && raw.ev_pricing.trim() ? raw.ev_pricing.trim() : null,
    hours: cleanHours(raw),
    source: "nrel",
    nonTeslaAccess: classifyNonTeslaAccess(raw) === "open" ? "open" : "unknown"
  };
}

async function queryNearbyRoute(apiKey: string, routePoints: LatLng[]): Promise<any[]> {
  // The key must go in the X-Api-Key header: developer.nlr.gov ignores api_key in a POST form body
  // (it answers 403 API_KEY_MISSING).
  const body = new URLSearchParams({
    route: toWktLineString(routePoints),
    distance: String(SEARCH_RADIUS_MILES),
    fuel_type: "ELEC",
    ev_network: "Tesla",
    ev_connector_type: "TESLA",
    ev_charging_level: "dc_fast",
    ev_power_kw_min: String(MIN_POWER_KW),
    status: "E",
    access: "public",
    country: "all", // default is US only; we need Canada too
    limit: "all"
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(NLR_NEARBY_ROUTE_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "X-Api-Key": apiKey
      },
      body: body.toString()
    });
    if (!response.ok) {
      throw new StationDataError(`Charger data service error (HTTP ${response.status}).`, "unavailable");
    }
    const data: any = await response.json();
    return Array.isArray(data?.fuel_stations) ? data.fuel_stations : [];
  } catch (err) {
    if (err instanceof StationDataError) throw err;
    throw new StationDataError("Charger data service did not respond.", "unavailable");
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Returns real Superchargers within 5 miles of the route that non-Tesla cars may use,
 * sorted by distance along it.
 */
export async function getStationsAlongRoute(route: DrivingRoute): Promise<ChargingStation[]> {
  const apiKey = readNrelKey();
  if (!apiKey) {
    throw new StationDataError("Charger data is not configured (NREL_API_KEY missing).", "not_configured");
  }

  const key = routeCacheKey(route);
  const cached = stationCache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.stations;
  }

  const queryPoints = simplifyPolyline(route.coordinates, MAX_ROUTE_POINTS_FOR_QUERY);
  let rawStations: any[];
  try {
    rawStations = await queryNearbyRoute(apiKey, queryPoints);
  } catch (err) {
    // One retry for transient failures.
    await new Promise(r => setTimeout(r, 700));
    rawStations = await queryNearbyRoute(apiKey, queryPoints).catch(() => {
      throw err;
    });
  }

  const index = buildRouteIndex(route.coordinates, route.distanceMiles);
  const seen = new Set<string>();
  const stations: ChargingStation[] = [];
  for (const raw of rawStations) {
    // A Toyota can't charge at a Tesla-only site, so never plan one.
    if (classifyNonTeslaAccess(raw) === "tesla-only") continue;
    const station = toChargingStation(raw);
    if (!station || seen.has(station.id)) continue;
    const proj = projectOntoRoute(index, station.position);
    if (proj.offRouteMiles > SEARCH_RADIUS_MILES) continue;
    seen.add(station.id);
    stations.push({
      ...station,
      distanceAlongRouteMiles: Math.round(proj.alongMiles * 10) / 10,
      offRouteMiles: Math.round(proj.offRouteMiles * 10) / 10,
      // ~1.5 min per off-route mile, each way
      detourTimeMinutes: Math.round(proj.offRouteMiles * 2 * 1.5)
    });
  }
  stations.sort((a, b) => (a.distanceAlongRouteMiles ?? 0) - (b.distanceAlongRouteMiles ?? 0));

  if (stationCache.size >= CACHE_MAX) {
    const oldest = stationCache.keys().next().value;
    if (oldest !== undefined) stationCache.delete(oldest);
  }
  stationCache.set(key, { at: Date.now(), stations });
  return stations;
}

