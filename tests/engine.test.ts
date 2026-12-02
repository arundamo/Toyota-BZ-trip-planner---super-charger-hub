// Run: npm test  (engine tests on simulated routes; no network needed)
import assert from 'node:assert/strict';
import { calculateRouteChargeTelemetry } from '../src/utils/routeCalculator';
import { simplifyPolyline, buildRouteIndex, projectOntoRoute, haversineMiles, findChargingGaps } from '../src/utils/routeGeometry';
import { DEFAULT_BZ_MODEL } from '../src/data/toyotaModels';
import type { ChargingStation, LatLng } from '../src/types';

let pass = 0; const t = (name: string, fn: () => void) => { fn(); pass++; console.log('✓', name); };

// An L-shaped "road": Toronto north to Sudbury-ish, then west to Thunder Bay-ish (curvy, far from straight line)
const leg1: LatLng[] = Array.from({ length: 200 }, (_, i) => ({ lat: 43.65 + (46.5 - 43.65) * i / 199, lng: -79.38 - 1.6 * i / 199 }));
const leg2: LatLng[] = Array.from({ length: 400 }, (_, i) => ({ lat: 46.5 + (48.38 - 46.5) * i / 399, lng: -80.98 - (89.25 - 80.98) * i / 399 }));
const road = [...leg1, ...leg2.slice(1)];
const polyMiles = road.slice(1).reduce((s, p, i) => s + haversineMiles(road[i], p), 0);
const ROUTE_MILES = Math.round(polyMiles * 1.15); // provider says the real road is longer than the polyline
const route = { coordinates: road, distanceMiles: ROUTE_MILES, durationMinutes: 900 };
const origin = road[0], dest = road[road.length - 1];

const mk = (id: string, p: LatLng, kw = 250): ChargingStation => ({
  id, name: `Tesla Supercharger - ${id}`, address: id, position: p, speedKw: kw, chargerType: 'V3 Supercharger',
  plugAndCharge: true, connectorType: 'NACS', totalStalls: 8, detourTimeMinutes: 0, source: 'nrel'
});
const idx = buildRouteIndex(road, ROUTE_MILES);
const atMile = (m: number, offLat = 0.01): LatLng => {
  let i = idx.cumulativeMiles.findIndex(c => c >= m); if (i < 1) i = 1;
  const a = road[i - 1], b = road[i], f = (m - idx.cumulativeMiles[i - 1]) / (idx.cumulativeMiles[i] - idx.cumulativeMiles[i - 1] || 1);
  return { lat: a.lat + f * (b.lat - a.lat) + offLat, lng: a.lng + f * (b.lng - a.lng) };
};

t('simplifyPolyline keeps endpoints and respects max', () => {
  const s = simplifyPolyline(road, 50);
  assert.ok(s.length <= 50); assert.deepEqual(s[0], road[0]); assert.deepEqual(s[s.length - 1], road[road.length - 1]);
});
t('projection along route is monotonic and scaled to provider distance', () => {
  assert.ok(Math.abs(projectOntoRoute(idx, dest).alongMiles - ROUTE_MILES) < 1);
  assert.ok(projectOntoRoute(idx, atMile(100)).alongMiles < projectOntoRoute(idx, atMile(300)).alongMiles);
  assert.ok(projectOntoRoute(idx, atMile(200, 0.02)).offRouteMiles < 2);
});

const dense = [80, 200, 320, 440, 560, 680, 800].filter(m => m < ROUTE_MILES - 20).map(m => mk(`m${m}`, atMile(m)));
// decoys: behind the start (south of Toronto) and far off-route
const decoys = [mk('behind', { lat: 43.15, lng: -79.25 }), mk('offroute', { lat: 45.2, lng: -84.15 })];

const plan = (stations: ChargingStation[], soc = 90, goal = 15, trip: 'one-way' | 'two-way' = 'one-way') =>
  calculateRouteChargeTelemetry(soc, origin, dest, stations, DEFAULT_BZ_MODEL, goal, trip, false, 'auto', { mode: 'off', customPercent: 0 } as any, false, null, route);

t('distance comes from the road route, not straight line x1.25', () => {
  const r = plan(dense);
  assert.ok(r.usesRoadRoute);
  const straight = haversineMiles(origin, dest) * 1.25;
  console.log(`   road=${ROUTE_MILES} mi, straight x1.25=${Math.round(straight)} mi, plan total=${r.totalDistanceMiles} mi, stops=${r.stops.length}`);
  assert.ok(Math.abs(r.totalDistanceMiles - ROUTE_MILES) <= ROUTE_MILES * 0.08, 'total ~ road distance (+ small detours)');
});
t('stops are ordered along the route and never behind/off-route decoys', () => {
  const r = plan([...dense, ...decoys]);
  const ids = r.stops.map(s => s.station.id);
  assert.ok(!ids.includes('behind') && !ids.includes('offroute'), `got ${ids}`);
  const miles = r.stops.map(s => s.distanceFromOriginMiles);
  assert.deepEqual(miles, [...miles].sort((a, b) => a - b));
  assert.equal(r.chargerGaps?.length, 0);
});
t('engine never returns a station that was not in its input', () => {
  const input = [...dense, ...decoys];
  const r = plan(input);
  for (const s of r.stops) assert.ok(input.some(i => i.id === s.station.id));
});
t('sparse chargers -> gap reported, no invented station', () => {
  const sparse = [mk('m80', atMile(80)), mk('m560', atMile(560))];
  const r = plan(sparse);
  console.log('   gaps:', JSON.stringify(r.chargerGaps));
  assert.ok((r.chargerGaps?.length ?? 0) >= 1);
  for (const s of r.stops) assert.ok(['m80', 'm560'].includes(s.station.id));
});
t('no chargers at all on a long trip -> gap from Start to Destination', () => {
  const r = plan([]);
  assert.equal(r.stops.length, 0);
  assert.equal(r.chargerGaps?.[0]?.fromLabel, 'Start');
  assert.equal(r.chargerGaps?.[0]?.toLabel, 'Destination');
});
t('round trip return leg uses the same chargers in reverse order', () => {
  const r = plan(dense, 90, 20, 'two-way');
  const back = r.returnStops.map(s => s.station.id);
  const backMiles = back.map(id => projectOntoRoute(idx, dense.find(d => d.id === id)!.position).alongMiles);
  assert.deepEqual(backMiles, [...backMiles].sort((a, b) => b - a));
  console.log(`   outbound=${r.outboundStops.length} return=${r.returnStops.length}`);
});
t('short trip: no stops, no gaps', () => {
  const short = { coordinates: road.slice(0, 15), distanceMiles: 22, durationMinutes: 25 };
  const r = calculateRouteChargeTelemetry(80, short.coordinates[0], short.coordinates[14], dense, DEFAULT_BZ_MODEL, 50, 'one-way', false, 'auto', undefined, false, null, short);
  assert.equal(r.stops.length, 0); assert.equal(r.chargerGaps?.length, 0);
  assert.ok(Math.abs(r.totalDistanceMiles - 22) <= 1, `total ${r.totalDistanceMiles}`);
});
t('findChargingGaps limits', () => {
  const g = findChargingGaps(500, [{ alongMiles: 100, label: 'A' }, { alongMiles: 400, label: 'B' }], { firstLegMiles: 150, middleLegMiles: 200, lastLegMiles: 200 }, 'Start', 'Destination');
  assert.equal(g.length, 1); assert.equal(g[0].fromLabel, 'A'); assert.equal(g[0].lengthMiles, 300);
});
console.log(`\n${pass} tests passed`);
