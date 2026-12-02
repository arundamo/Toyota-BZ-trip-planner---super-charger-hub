// Run: npm test  (Dec 2026 safety + speed fixes; no network or keys needed)
import assert from 'node:assert/strict';
import { classifyNonTeslaAccess, toChargingStation } from '../src/server/stationService';
import { analyzeRouteHandler, GEMINI_MODELS, clearTipsCache } from '../src/server/corridorService';
import { isPlanStale } from '../src/utils/planState';
import { getArrivalMarginLevel } from '../src/utils/arrivalMargin';

let pass = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); pass++; console.log('✓', name); };

// ---- mocked ORS, NREL and Gemini ----
process.env.ORS_API_KEY = 'test-ors'; process.env.NREL_API_KEY = 'test-nrel'; process.env.GEMINI_API_KEY = 'test-gemini';
const calls: string[] = [];
const line = Array.from({ length: 50 }, (_, i) => [-79.38 - i * 0.2, 43.65 + i * 0.05]);
const station = (id: number, i: number, access: string, connectors = ['TESLA']) => ({
  id, station_name: `Tesla Supercharger`, street_address: `${id} Main St`, city: `Town${id}`, state: 'ON', zip: 'N0N',
  latitude: line[i][1] + 0.01, longitude: line[i][0], ev_dc_fast_num: 8, access_days_time: access, ev_connector_types: connectors,
  ev_charging_units: [{ connectors: { NACS: { power_kw: 250, port_count: 8 } } }]
});
(globalThis as any).fetch = async (input: any) => {
  const url = typeof input === 'string' ? input : input?.url ?? String(input);
  calls.push(url);
  if (url.includes('openrouteservice')) {
    return new Response(JSON.stringify({ features: [{ geometry: { coordinates: line }, properties: { summary: { distance: 700000, duration: 25000 } } }] }), { status: 200 });
  }
  if (url.includes('developer.nlr.gov')) {
    return new Response(JSON.stringify({ fuel_stations: [
      station(10, 10, '24 hours daily. NACS partner enabled.'),
      station(20, 20, '24 hours daily. Open to Teslas only.'),
      station(30, 30, '24 hours daily. Open to all vehicles.', ['J1772COMBO', 'TESLA']),
      station(40, 40, '24 hours daily')
    ] }), { status: 200 });
  }
  if (url.includes('generativelanguage')) {
    await new Promise(r => setTimeout(r, 300)); // Gemini is slow
    return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify({ routeExplanation: 'Precondition before each stop.' }) }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response('{}', { status: 404 });
};
const run = async (body: any) => {
  let status = 200, json: any;
  const res = { setHeader() {}, status(s: number) { status = s; return res; }, json(j: any) { json = j; return res; }, end() { return res; } };
  await analyzeRouteHandler({ method: 'POST', body }, res); return { status, json };
};
const base = { origin: 'A', destination: 'B', originCoords: { lat: 43.65, lng: -79.38 }, destCoords: { lat: 46.1, lng: -89.18 }, startingSoc: 90, targetDestinationSoc: 15, distanceUnit: 'km' };

(async () => {
  await t('NREL access note is read correctly', () => {
    assert.equal(classifyNonTeslaAccess({ access_days_time: '24 hours daily. NACS partner enabled.' }), 'open');
    assert.equal(classifyNonTeslaAccess({ access_days_time: '24 hours daily. Open to all vehicles.' }), 'open');
    assert.equal(classifyNonTeslaAccess({ access_days_time: '24 hours daily. Open to Teslas only.' }), 'tesla-only');
    assert.equal(classifyNonTeslaAccess({ access_days_time: '24 hours daily', ev_connector_types: ['J1772COMBO', 'TESLA'] }), 'open');
    assert.equal(classifyNonTeslaAccess({ access_days_time: '24 hours daily', ev_connector_types: ['TESLA'] }), 'unknown');
    assert.equal(classifyNonTeslaAccess({}), 'unknown');
  });
  await t('hours text drops the access note', () => {
    const s = toChargingStation(station(1, 1, '24 hours daily. NACS partner enabled.'))!;
    assert.equal(s.hours, '24 hours daily'); assert.equal(s.nonTeslaAccess, 'open');
  });

  let first: Awaited<ReturnType<typeof run>>;
  await t('Tesla-only sites are never returned; unknown ones are flagged', async () => {
    clearTipsCache();
    first = await run(base);
    assert.equal(first.status, 200);
    const ids = first.json.stations.map((s: any) => s.id);
    assert.ok(!ids.includes('nrel-20'), `Tesla-only site returned: ${ids}`);
    assert.deepEqual(ids, ['nrel-10', 'nrel-30', 'nrel-40']);
    const byId = Object.fromEntries(first.json.stations.map((s: any) => [s.id, s.nonTeslaAccess]));
    assert.deepEqual(byId, { 'nrel-10': 'open', 'nrel-30': 'open', 'nrel-40': 'unknown' });
  });
  await t('Gemini model list has no made-up model names', () => {
    assert.ok(!GEMINI_MODELS.some(m => /hydrogen|gemini-4/.test(m)), GEMINI_MODELS.join(','));
  });
  await t('first request asks Gemini; a repeat trip reuses route, stations and tips in < 500 ms', async () => {
    assert.equal(first.json.source, 'gemini');
    assert.equal(first.json.explanation, 'Precondition before each stop.');
    calls.length = 0;
    const started = Date.now();
    const again = await run(base);
    const ms = Date.now() - started;
    console.log(`   repeat took ${ms} ms, outside calls: ${calls.length}`);
    assert.equal(again.json.explanation, first.json.explanation);
    assert.equal(calls.length, 0, `unexpected calls: ${calls}`);
    assert.ok(ms < 500);
  });
  await t('changing a setting that changes the numbers asks Gemini again', async () => {
    calls.length = 0;
    await run({ ...base, startingSoc: 70 });
    assert.ok(calls.some(u => u.includes('generativelanguage')));
  });

  await t('results are stale as soon as From or To changes', () => {
    const planned = { originInput: 'Waterloo, ON', destInput: 'Guelph, ON', originCoords: { lat: 43.4643, lng: -80.5204 }, destCoords: { lat: 43.5448, lng: -80.2482 } };
    assert.equal(isPlanStale(planned, 'Waterloo, ON', 'Guelph, ON', planned.originCoords, planned.destCoords), false);
    assert.equal(isPlanStale(planned, 'Toronto, ON', 'Guelph, ON', planned.originCoords, planned.destCoords), true, 'text changed');
    assert.equal(isPlanStale(planned, 'Waterloo, ON', 'Guelph, ON', planned.originCoords, { lat: 48.38, lng: -89.25 }), true, 'coords changed');
    assert.equal(isPlanStale(planned, 'Waterloo, ON', 'Guelph, ON', planned.originCoords, null), true, 'place cleared');
    assert.equal(isPlanStale(planned, 'Guelph, ON', 'Waterloo, ON', planned.destCoords, planned.originCoords), true, 'swapped');
    assert.equal(isPlanStale(null, 'x', 'y', null, null), false);
  });
  await t('arrival warnings cover everything under 25%, red under 15%', () => {
    assert.equal(getArrivalMarginLevel(11), 'low');
    assert.equal(getArrivalMarginLevel(14), 'low');
    assert.equal(getArrivalMarginLevel(15), 'tight');
    assert.equal(getArrivalMarginLevel(21), 'tight');
    assert.equal(getArrivalMarginLevel(25), 'tight');
    assert.equal(getArrivalMarginLevel(26), 'ok');
  });
  console.log(`\n${pass} tests passed`);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
