// Run: npm test  (server handler with ORS + NREL mocked; no network or keys needed)
import assert from 'node:assert/strict';
import { analyzeRouteHandler } from '../src/server/corridorService';

process.env.ORS_API_KEY = 'test-ors'; process.env.NREL_API_KEY = 'test-nrel'; delete process.env.GEMINI_API_KEY;
const calls: any[] = [];
let nrelMode: 'ok' | 'fail' = 'ok'; let orsMode: 'ok' | 'noroute' | 'fail' = 'ok';
const line = Array.from({ length: 50 }, (_, i) => [-79.38 - i * 0.2, 43.65 + i * 0.05]);
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push({ url, init });
  if (url.includes('openrouteservice')) {
    if (orsMode === 'fail') return new Response('x', { status: 503 });
    if (orsMode === 'noroute') return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ features: [{ geometry: { coordinates: line }, properties: { summary: { distance: 700000, duration: 25000 } } }] }), { status: 200 });
  }
  if (url.includes('developer.nlr.gov')) {
    if (nrelMode === 'fail') return new Response('x', { status: 500 });
    const mid = line[25];
    return new Response(JSON.stringify({ fuel_stations: [
      { id: 1, station_name: 'Tesla Supercharger', street_address: '1 Main St', city: 'Midtown', state: 'ON', zip: 'N0N', latitude: mid[1] + 0.01, longitude: mid[0], ev_dc_fast_num: 12, ev_pricing: null, access_days_time: '24 hours daily', ev_charging_units: [{ connectors: { NACS: { power_kw: 250, port_count: 12 } } }] },
      { id: 2, station_name: 'Far Away Supercharger', latitude: 50, longitude: -100, ev_dc_fast_num: 8 }
    ] }), { status: 200 });
  }
  return new Response('{}', { status: 404 }); // photon etc.
};
const run = async (body: any) => { let status = 200, json: any; const res = { setHeader() {}, status(s: number) { status = s; return res; }, json(j: any) { json = j; return res; }, end() { return res; } };
  await analyzeRouteHandler({ method: 'POST', body }, res); return { status, json }; };
const base = { origin: 'A', destination: 'B', originCoords: { lat: 43.65, lng: -79.38 }, destCoords: { lat: 46.1, lng: -89.18 }, startingSoc: 90, targetDestinationSoc: 15, distanceUnit: 'km' };

(async () => {
  let r = await run(base);
  assert.equal(r.status, 200);
  const nrel = calls.find(c => c.url.includes('developer.nlr.gov'));
  const params = new URLSearchParams(nrel.init.body);
  for (const [k, v] of Object.entries({ country: 'all', ev_network: 'Tesla', ev_connector_type: 'TESLA', ev_charging_level: 'dc_fast', fuel_type: 'ELEC', status: 'E', ev_power_kw_min: '250', distance: '5' })) assert.equal(params.get(k), v, k);
  assert.ok(params.get('route')!.startsWith('LINESTRING(-79.38'));
  assert.equal(nrel.init.method, 'POST');
  assert.equal(r.json.stations.length, 1, 'far-away station dropped');
  assert.equal(r.json.stations[0].source, 'nrel'); assert.ok(r.json.stations[0].distanceAlongRouteMiles > 0);
  assert.ok(Math.abs(r.json.route.distanceMiles - 434.96) < 0.1);
  assert.ok(!JSON.stringify(r.json).match(/Interstate Corridor|synth-|availableStalls|costPerKwh/));
  console.log('✓ 200 OK, NREL params correct (country=all, nlr.gov, POST), 1 real station, route', Math.round(r.json.route.distanceMiles), 'mi, gaps:', r.json.chargerGaps.length);
  console.log('  tip:', r.json.explanation);

  calls.length = 0; r = await run({ ...base, origin: 'A2' });
  console.log('✓ second call', calls.some(c => c.url.includes('openrouteservice')) ? 'hit ORS again' : 'served route from cache');

  orsMode = 'noroute'; r = await run({ ...base, destCoords: { lat: 10, lng: 10 } });
  assert.equal(r.status, 422); assert.ok(!r.json.stations); console.log('✓ no route ->', r.status, r.json.error);
  orsMode = 'fail'; r = await run({ ...base, destCoords: { lat: 11, lng: 11 } });
  assert.equal(r.status, 503); console.log('✓ routing down ->', r.status, r.json.code);
  orsMode = 'ok'; nrelMode = 'fail'; line.forEach(p => { p[1] += 0.3; }); r = await run({ ...base, destCoords: { lat: 45, lng: -80 } });
  assert.equal(r.status, 503); assert.ok(!r.json.stations); console.log('✓ NREL down ->', r.status, r.json.code, '(no fake stations)');
  delete process.env.ORS_API_KEY; r = await run({ ...base, destCoords: { lat: 44, lng: -81 } });
  assert.equal(r.json.code, 'routing_not_configured'); console.log('✓ missing ORS key ->', r.json.code);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
