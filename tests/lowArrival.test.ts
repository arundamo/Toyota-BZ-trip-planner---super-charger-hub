// Run: npm test  (low-arrival safety: never plan to reach a charger under 15% when a real alternative exists)
import assert from 'node:assert/strict';
import { calculateRouteChargeTelemetry, SAFE_ARRIVAL_SOC } from '../src/utils/routeCalculator';
import { DEFAULT_BZ_MODEL } from '../src/data/toyotaModels';
import type { ChargingStation, LatLng } from '../src/types';

let pass = 0; const t = (name: string, fn: () => void) => { fn(); pass++; console.log('✓', name); };

// Toronto -> Montreal-like straight-ish road (~340 mi / 550 km), 400 points.
const A: LatLng = { lat: 43.65, lng: -79.38 }, B: LatLng = { lat: 45.5, lng: -73.57 };
const road: LatLng[] = Array.from({ length: 400 }, (_, i) => ({ lat: A.lat + (B.lat - A.lat) * i / 399, lng: A.lng + (B.lng - A.lng) * i / 399 }));
const route = { coordinates: road, distanceMiles: 342, durationMinutes: 330 };
const atMile = (m: number): LatLng => { const f = m / 342; const i = Math.min(398, Math.floor(f * 399)); return { lat: road[i].lat + 0.005, lng: road[i].lng }; };
const mk = (id: string, mile: number): ChargingStation => ({
  id, name: `Tesla Supercharger - ${id}`, address: id, position: atMile(mile), speedKw: 250, chargerType: 'V3 Supercharger',
  plugAndCharge: true, connectorType: 'NACS', totalStalls: 8, detourTimeMinutes: 0, source: 'nrel', city: id
});
// Real T4 layout, roughly: Whitby, Belleville, Napanee, Kingston x2, Gananoque, Brockville, Cornwall
const stations = [mk('Whitby', 30), mk('Belleville', 115), mk('Napanee', 135), mk('Kingston', 160), mk('Kingston2', 163), mk('Gananoque', 178), mk('Brockville', 210), mk('Cornwall', 270)];
const winter = { mode: 'auto', customPercent: 20 } as const;
const plan = (soc: number, goal: number, st = stations, trip: 'one-way' | 'two-way' = 'one-way') =>
  calculateRouteChargeTelemetry(soc, A, B, st, DEFAULT_BZ_MODEL, goal, trip, false, 'auto', winter as any, false, null, route);

t('T4-like winter trip: every planned stop is reached at 15% or more', () => {
  const r = plan(80, 20);
  console.log('   stops:', r.stops.map(s => `${s.station.id}@${s.arrivalSoc}%→${s.targetDepartureSoc}%`).join(', '), '| arrive', r.destinationArrivalSoc + '%');
  assert.ok(r.stops.length >= 1);
  for (const s of r.stops) assert.ok(s.arrivalSoc >= SAFE_ARRIVAL_SOC, `${s.station.id} arrival ${s.arrivalSoc}%`);
  assert.ok(!r.cannotCompleteSafely);
});
t('round trip: outbound and return stops are all reached at 15% or more', () => {
  // Add a charger near the turnaround (like Montreal / Laval) so the round trip is possible.
  const r = plan(80, 20, [...stations, mk('Montreal', 335)], 'two-way');
  assert.ok(!r.cannotCompleteSafely);
  assert.ok(r.returnStops.length >= 1);
  console.log('   out:', r.outboundStops.map(s => `${s.station.id}@${s.arrivalSoc}%`).join(', '), '| back:', r.returnStops.map(s => `${s.station.id}@${s.arrivalSoc}%`).join(', '));
  for (const s of r.stops) assert.ok(s.arrivalSoc >= SAFE_ARRIVAL_SOC, `${s.station.id} arrival ${s.arrivalSoc}%`);
});
t('when the only charger can only be reached low, the plan still uses it (no invented stop)', () => {
  const r = plan(80, 20, [mk('Gananoque', 178)]);
  for (const s of r.stops) assert.equal(s.station.id, 'Gananoque');
});
console.log(`\n${pass} tests passed`);
