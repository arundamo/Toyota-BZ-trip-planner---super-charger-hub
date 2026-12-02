# P1-01 — Real chargers + real driving routes (no invented stations)

**Phase:** 1 — Trustworthy · **Priority:** P0 (blocker) · **Owner:** Claude Code (dev) · **PO:** Claude (product)

## Why

Today the app plans trips on a 78-station hard-coded list, straight-line distances × 1.25, and **synthetic "Tesla Supercharger – Interstate Corridor (Mile X)" stations** generated on a straight line. In production (Dec 1 2026):

- Toronto → Thunder Bay returned fake chargers in **Lake Huron** (44.16,-82.45), **Michigan** (45.21,-84.15 and 46.27,-85.85) and **Lake Superior** (47.33,-87.55). It reported 1,205 km (the real drive is ≈1,400 km), and it suggested Kitchener/St. Catharines/Grimsby, which are behind or off the route.
- Calgary → Saskatoon returned **only** synthetic stations.

A driver could plan around a charger that does not exist. That is the single biggest risk to the product.

## Goal

Every plan uses **(a)** a real driving route and **(b)** real Tesla Superchargers that a Toyota bZ can use, found along that route. When there is a real gap, the app **says so** instead of inventing a station.

## Out of scope (later tickets)

UI redesign of results, open-in-Maps, amenities, weather/elevation energy model, CCS networks, multi-stop trips.

---

## Implementation

### 0. Repo facts (read first)
- Production runs on **Google AI Studio → Cloud Run** via `server.ts` (Express). `vercel.json` and `api/*.ts` are leftovers and **not used**.
- Secrets come from AI Studio Settings → Secrets in production, and from `.env` locally. Never commit real keys. `.env.example` holds placeholders only.
- The trip plan is computed **twice**: on the server (`src/server/corridorService.ts → analyzeRouteHandler`, only used to feed the AI tips) and on the client (`src/App.tsx` calls `calculateRouteChargeTelemetry` at ~L607 and ~L695). The client also calls `getFallbackStations` directly (~L559, ~L599).
- The engine lives in `src/utils/routeCalculator.ts`. Every distance goes through `getDistanceMiles()` (haversine × 1.25).

### 1. Routing service — `src/server/routingService.ts` (new)
- `getDrivingRoute(origin: LatLng, dest: LatLng): Promise<DrivingRoute>`
  ```ts
  interface DrivingRoute {
    coordinates: LatLng[];      // full geometry, for the map
    distanceMiles: number;
    durationMinutes: number;
    provider: 'openrouteservice';
  }
  ```
- Provider: **OpenRouteService** `POST https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson` (the old `api.openrouteservice.org` host was retired 2026-11-24), API key from `ORS_API_KEY` (Authorization header). Hide the provider behind this interface so it can be swapped for Google Routes later.
- Timeout 8 s, one retry on 5xx/429. If routing fails, return an error to the client ("Couldn't get a driving route right now. Try again."). **Do not fall back to straight lines.**
- Add `ORS_API_KEY="MY_ORS_API_KEY"` to `.env.example`, and add a check to `/api/health` (`routingConfigured`).

### 2. Station service — `src/server/stationService.ts` (new)
- `getStationsAlongRoute(route: DrivingRoute): Promise<ChargingStation[]>`
- Use the **NREL / NLR Alternative Fuel Stations "nearby-route" API**. **Note the new domain:**
  `POST https://developer.nlr.gov/api/alt-fuel-stations/v1/nearby-route.json` (form-urlencoded body; POST because the route string is long)
  - `api_key` = `process.env.NREL_API_KEY`
  - `route` = `LINESTRING(lng lat, lng lat, …)` built from the **simplified** route (Douglas-Peucker down to ≤ 300 points; write a small util, no new dependency needed)
  - `distance` = `5` (miles from route)
  - `fuel_type=ELEC`, `ev_network=Tesla`, `ev_connector_type=TESLA`, `ev_charging_level=dc_fast`, `status=E`, `access=public`
  - **`country=all`** (the default is US only, which would drop every Canadian station)
  - `ev_power_kw_min=250`. This keeps V3/V4 sites and drops older V2 (≤150 kW) sites, which generally don't serve non-Tesla EVs.
  - `limit=all`
- Map each NREL station → `ChargingStation`:
  - `id` = `nrel-${id}`, `name` = `station_name`, `address` = street, city, state zip
  - `position` from latitude/longitude
  - `speedKw` = max `power_kw` in `ev_charging_units[].connectors`, default 250
  - `chargerType` = `speedKw >= 325 ? 'V4 Supercharger' : 'V3 Supercharger'`
  - `connectorType` = `'NACS'`
  - `totalStalls` = `ev_dc_fast_num`
  - `plugAndCharge` = `true` only for the vehicle's own flag (bZ 2026 supports it); don't claim it per station
  - `pricingText` = `ev_pricing` (raw string or null), `hours` = `access_days_time`, `source` = `'nrel'`
- Compute for each station: `distanceAlongRouteMiles` (project onto the route polyline, cumulative distance) and `offRouteMiles`. Keep stations with `offRouteMiles <= 5`, sorted by `distanceAlongRouteMiles`.
- Cache responses in memory (LRU, key = rounded origin/dest + filters, TTL 24 h).

### 3. Types — `src/types.ts`
- Add to `ChargingStation`: `distanceAlongRouteMiles?`, `offRouteMiles?`, `pricingText?: string | null`, `hours?: string | null`, `source: 'nrel' | 'cache'`.
- **Remove** `availableStalls`, `status` ('busy'/'maintenance') and `costPerKwh` (they were fake). Fix every usage: `RoutePanel.tsx` (min-stalls filter + "x / y" display), `MapContainer.tsx` (cost, stalls free, % available), `ChargingSimulator.tsx` (cost). Show `totalStalls` as "N stalls" and price as `pricingText` or "Price shown in Tesla app".

### 4. API contract — `POST /api/analyze-route`
Response becomes:
```json
{
  "route": { "coordinates": [...], "distanceMiles": 0, "durationMinutes": 0 },
  "stations": [ /* ChargingStation with distanceAlongRouteMiles */ ],
  "gaps": [ { "fromMile": 0, "toMile": 0, "lengthMiles": 0 } ],
  "explanation": "...",
  "source": "gemini | corridor-fallback"
}
```
- `gaps` = any stretch (origin → first station, between stations, last station → destination) longer than the vehicle's usable range at a 10% buffer.
- For round trips, reuse the same route reversed (don't make a second routing call).

### 5. Engine — `src/utils/routeCalculator.ts`
- `calculateRouteChargeTelemetry` takes the route (`distanceMiles` + stations with `distanceAlongRouteMiles`) instead of only origin/dest coords.
- Every leg distance = difference of `distanceAlongRouteMiles` (origin = 0, destination = `route.distanceMiles`), plus `offRouteMiles` × 2 for the detour. **No haversine for trip legs.** Keep haversine only for "is it near the destination" checks.
- Replace `filterStationsAlongCorridor` / `sortStationsAlongVector` with "stations already sorted along the route".
- If the plan can't reach the destination because of a gap, return `feasible: false` plus the gap. **Never** add stations.

### 6. Delete invented data
- Delete `bridgeCorridorGaps` and the synthetic block in `getFallbackStations` (`corridor-nacs-midway-*`, `synth-corridor-*`).
- Remove the client calls to `getFallbackStations` in `App.tsx`. If the API fails, show an error state, **not** a plan.
- Keep `FALLBACK_STATIONS` only if it's still needed for address autocomplete; otherwise delete it. `POPULAR_LOCATIONS_INDEX` can stay.

### 7. Client
- Draw `route.coordinates` on the map (`RouteMap.tsx`, outbound + return polylines) instead of a straight line.
- Show total distance/time from `route`.
- **Gap banner** when `feasible === false`: "No compatible Supercharger within your range between {A} and {B} ({N} km). Consider charging to a higher %, or use a CCS/Level 2 charger on this stretch." The banner must be impossible to miss and must appear above the stop list.
- Each stop card: name, address, "N stalls", up to X kW, hours if present, price text or "Price in Tesla app", plus a small "Data: NREL AFDC" note.

### 8. AI tips
- Pass the real distance, real stop names and any gap into the Gemini prompt. Add a rule that if there is a gap, the first tip must mention it. Fix the model list (`gemini-4-hydrogen` is not a real model name; use a current Flash model id and keep the fallback chain).

### 9. Cleanup
- Delete `vercel.json` and `api/` (unused; Cloud Run uses `server.ts`). Update `README.md`: hosting = AI Studio / Cloud Run, env vars = `GEMINI_API_KEY`, `NREL_API_KEY`, `ORS_API_KEY`.
- Use `process.env.PORT || 3000` in `server.ts`.

---

## Acceptance criteria

1. No code path can produce a station that didn't come from NREL (grep: no `synth-`, `corridor-nacs-midway`, or `Interstate Corridor` strings remain).
2. Route distance comes from the routing provider and the map shows the road geometry.
3. Each returned station is within 5 mi of the route and ordered by `distanceAlongRouteMiles`.
4. Canadian stations are returned (`country=all`).
5. No UI shows available stalls, busy/maintenance status, or a $/kWh number that didn't come from `ev_pricing`.
6. Routing or NREL failure → clear error message; the app never silently shows a straight-line or fake plan.
7. `npm run lint` passes; no real key appears anywhere in the repo.

## Test cases (run against local dev, then against evchargestops.com after deploy)

| # | Trip | Settings | Expected |
|---|---|---|---|
| T1 | Toronto, ON → Thunder Bay, ON | bZ 2026 XLE FWD, 90% → 15% | Distance ≈ 1,350–1,450 km. Every stop is a real Ontario station on Hwy 400/11/17 (e.g. Barrie, Parry Sound/Sudbury, Sault Ste. Marie/Wawa area, if NREL lists them). **No stop south or west of Toronto. No US stops.** If NREL has a stretch with no V3+ site longer than range → gap banner, no fake station. |
| T2 | Calgary, AB → Saskatoon, SK | same | Only real stations, or a gap banner. Zero synthetic names. |
| T3 | Waterloo, ON → Guelph, ON | 80% → 50% | 0 stops, "No stops needed", road distance ≈ 30 km (not straight-line × 1.25). |
| T4 | Toronto, ON → Montreal, QC | 80% → 20% | 1–2 real stops along the 401/20 (e.g. Kingston area). Distance ≈ 540 km. |
| T5 | Toronto, ON → New York, NY | 90% → 20% | Cross-border; US + CA stations both appear; border allowance still shown. |
| T6 | Toronto → Montreal, round trip | 80% → 20% | Return leg uses the same stations in reverse; one routing call (check server log). |
| T7 | Routing key missing/invalid | — | Friendly error, no plan, no crash. `/api/health` shows `routingConfigured: false`. |
| T8 | NREL key missing/invalid | — | Friendly error, no plan, no fake stations. |
| T9 | Repeat T4 within 24 h | — | Second request served from cache (server log), response < 500 ms. |

Add unit tests (Vitest) for: polyline simplification, distance-along-route projection, gap detection, and "engine never returns a station not in its input".

## Definition of done
All acceptance criteria and T1–T9 pass locally → push to GitHub → pull in AI Studio (Settings → GitHub) → add `ORS_API_KEY` to AI Studio Secrets → redeploy → PO re-runs T1–T5 on evchargestops.com.
