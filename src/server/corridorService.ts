import { GoogleGenAI, Type } from "@google/genai";
import { POPULAR_LOCATIONS_INDEX, getDistance } from "../data/popularLocations";
import { getDrivingRoute, RoutingError, DrivingRoute } from "./routingService";
import type { ChargingStation } from "../types";
import { getStationsAlongRoute, StationDataError } from "./stationService";

let geminiClient: GoogleGenAI | null = null;

/** Gemini models to try, in order. Only real, published model names belong here. */
export const GEMINI_MODELS = ["gemini-3.1-flash-lite", "gemini-flash-latest"];
/** Stop trying Gemini after this long and use the built-in tips instead. */
const GEMINI_TIME_BUDGET_MS = 6000;

// Tips cache. The key is the full prompt, which holds every computed fact, so the same
// trip with the same settings gets the same tips without another Gemini call.
const TIPS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** If Gemini failed, remember that briefly so repeat requests don't wait on it again. */
const TIPS_FALLBACK_TTL_MS = 10 * 60 * 1000;
const TIPS_CACHE_MAX = 500;
const tipsCache = new Map<string, { at: number; ttl: number; text: string; source: 'gemini' | 'corridor-fallback' }>();

function readTipsCache(key: string) {
  const hit = tipsCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > hit.ttl) {
    tipsCache.delete(key);
    return null;
  }
  return hit;
}

function writeTipsCache(key: string, text: string, source: 'gemini' | 'corridor-fallback') {
  if (tipsCache.size >= TIPS_CACHE_MAX) {
    const oldest = tipsCache.keys().next().value;
    if (oldest !== undefined) tipsCache.delete(oldest);
  }
  tipsCache.set(key, {
    at: Date.now(),
    ttl: source === 'gemini' ? TIPS_CACHE_TTL_MS : TIPS_FALLBACK_TTL_MS,
    text,
    source
  });
}

/** For tests only. */
export function clearTipsCache() {
  tipsCache.clear();
}

export function getGeminiClient(): GoogleGenAI | null {
  // Read and clean the API key (trimming quotes and whitespace)
  const rawKey = process.env.GEMINI_API_KEY || "";
  const apiKey = rawKey.trim().replace(/^["']|["']$/g, '');

  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }

  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 10000,
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return geminiClient;
}

// Helper to set standard CORS headers
export function setCorsHeaders(res: any) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );
}

// Handler for address autocomplete lookup
export async function addressLookupHandler(req: any, res: any) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const query = (req.query?.q as string || "").trim();
  if (!query || query.length < 2) {
    return res.json({ suggestions: [] });
  }

  const queryLower = query.toLowerCase();
  const suggestions: Array<{
    id: string;
    displayName: string;
    mainText: string;
    secondaryText: string;
    lat: number;
    lng: number;
    type: 'city' | 'address' | 'poi' | 'supercharger';
  }> = [];

  // 1. Check local indexed locations for immediate matches
  const localMatches = POPULAR_LOCATIONS_INDEX.filter(loc => 
    loc.displayName.toLowerCase().includes(queryLower) ||
    loc.mainText.toLowerCase().includes(queryLower) ||
    loc.secondaryText.toLowerCase().includes(queryLower)
  );

  localMatches.slice(0, 5).forEach((loc, idx) => {
    suggestions.push({
      id: `local-${idx}-${loc.mainText}`,
      displayName: loc.displayName,
      mainText: loc.mainText,
      secondaryText: loc.secondaryText,
      lat: loc.lat,
      lng: loc.lng,
      type: loc.type
    });
  });

  // 2. Query Photon geocoder (OpenStreetMap based)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);

    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=8&lang=en`;
    const response = await fetch(photonUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Toyota-BZ-Charger-Finder/1.0'
      }
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      const features = data.features || [];

      for (const feature of features) {
        const props = feature.properties || {};
        const coords = feature.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;

        const lng = coords[0];
        const lat = coords[1];

        const name = props.name || props.street || props.city || "";
        const parts: string[] = [];
        if (props.housenumber && props.street) parts.push(`${props.housenumber} ${props.street}`);
        else if (props.street) parts.push(props.street);
        if (props.city && props.city !== name) parts.push(props.city);
        if (props.state) parts.push(props.state);
        if (props.country) parts.push(props.country);

        const secondary = parts.join(", ");
        const displayName = name ? (secondary ? `${name}, ${secondary}` : name) : secondary;

        if (!displayName) continue;

        let placeType: 'city' | 'address' | 'poi' | 'supercharger' = 'address';
        if (props.type === 'city' || props.type === 'town' || props.osm_value === 'city') {
          placeType = 'city';
        } else if (props.osm_key === 'amenity' || props.osm_key === 'tourism' || props.osm_key === 'shop') {
          placeType = 'poi';
        }

        const alreadyExists = suggestions.some(s => 
          Math.abs(s.lat - lat) < 0.005 && Math.abs(s.lng - lng) < 0.005
        );

        if (!alreadyExists) {
          suggestions.push({
            id: `osm-${props.osm_id || Math.random().toString(36).substring(2, 8)}`,
            displayName,
            mainText: name || props.city || displayName,
            secondaryText: secondary || props.country || "",
            lat,
            lng,
            type: placeType
          });
        }
      }
    }
  } catch (err) {
    // Fallback quietly to local results
  }

  res.json({ suggestions: suggestions.slice(0, 10) });
}

// Handler for reverse geocoding GPS coordinates
export async function reverseGeocodeHandler(req: any, res: any) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const lat = parseFloat(req.query?.lat as string);
  const lng = parseFloat(req.query?.lng as string);

  if (isNaN(lat) || isNaN(lng)) {
    return res.status(400).json({ error: "Valid latitude and longitude required" });
  }

  // Check if near any major indexed city first
  for (const city of POPULAR_LOCATIONS_INDEX) {
    const dist = getDistance({ lat, lng }, { lat: city.lat, lng: city.lng });
    if (dist < 8) {
      return res.json({
        displayName: `Current Location (${city.displayName})`,
        mainText: "Current Location",
        secondaryText: city.displayName,
        city: city.mainText,
        lat,
        lng
      });
    }
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const nominatimUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1`;
    const response = await fetch(nominatimUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Toyota-BZ-Charger-Finder/1.0 (Toyota BZ Charger Hub)'
      }
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const data = await response.json();
      const addr = data.address || {};
      const cityName = addr.city || addr.town || addr.village || addr.municipality || addr.county || "";
      const stateName = addr.state || addr.province || "";
      const countryName = addr.country || "";

      let formattedCityState = [cityName, stateName, countryName].filter(Boolean).join(", ");
      if (!formattedCityState) {
        formattedCityState = data.display_name?.split(",").slice(0, 3).join(", ") || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      }

      return res.json({
        displayName: `Current Location (${formattedCityState})`,
        mainText: cityName ? `Current Location (${cityName})` : "Current Location",
        secondaryText: formattedCityState,
        city: cityName,
        lat,
        lng
      });
    }
  } catch (err) {
    // Reverse geocode fallback
  }

  res.json({
    displayName: `Current Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    mainText: "Current Location",
    secondaryText: `${lat.toFixed(4)}°N, ${Math.abs(lng).toFixed(4)}°W`,
    lat,
    lng
  });
}

// Handler for route and charging station analysis
export async function analyzeRouteHandler(req: any, res: any) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  // Parse body whether it arrives as JSON object or raw string
  let body: any = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  body = body || {};

  const {
    origin,
    destination,
    originCoords: bodyOriginCoords,
    destCoords: bodyDestCoords,
    routeCoords,
    startingSoc,
    targetDestinationSoc,
    tripType,
    hasDestinationCharging,
    stopsPreference,
    vehicleSpecs,
    weatherAdjustment,
    homeChargingActive,
    distanceUnit,
    filterPnC,
    filterNacsOnly,
    minPowerKw,
    carRangeEstimate
  } = body;

  if (!origin || !destination) {
    return res.status(400).json({ error: "Origin and destination are required" });
  }

  const initialSocPercent = typeof startingSoc === 'number' ? startingSoc : 80;
  const desiredDestSoc = typeof targetDestinationSoc === 'number' ? targetDestinationSoc : 20;
  const normalizedTripType = tripType === 'two-way' ? 'two-way' : 'one-way';
  const normalizedUnit = distanceUnit === 'miles' ? 'miles' : 'km';

  // Resolve origin and destination coordinates from request, popular index, or Photon geocoder
  const resolveCoordsServer = async (name: string, explicit?: any) => {
    if (explicit && typeof explicit.lat === 'number' && typeof explicit.lng === 'number') {
      return { lat: explicit.lat, lng: explicit.lng };
    }
    const lower = name.trim().toLowerCase();
    const local = POPULAR_LOCATIONS_INDEX.find(
      item =>
        lower.includes(item.mainText.toLowerCase()) ||
        item.displayName.toLowerCase().includes(lower)
    );
    if (local) return { lat: local.lat, lng: local.lng };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(name)}&limit=1&lang=en`;
      const response = await fetch(photonUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Toyota-BZ-Charger-Finder/1.0' }
      });
      clearTimeout(timeoutId);
      if (response.ok) {
        const data = await response.json();
        const coords = data?.features?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          return { lat: coords[1], lng: coords[0] };
        }
      }
    } catch {
      // Quietly continue
    }
    return null;
  };

  let originCoords = await resolveCoordsServer(
    origin,
    bodyOriginCoords || (Array.isArray(routeCoords) ? routeCoords[0] : null)
  );
  let destCoords = await resolveCoordsServer(
    destination,
    bodyDestCoords || (Array.isArray(routeCoords) ? routeCoords[1] : null)
  );

  if (!originCoords || !destCoords) {
    return res.status(400).json({
      error: "We couldn't find one of those places. Pick a suggestion from the list and try again.",
      code: "place_not_found"
    });
  }

  // 1. Real driving route (never a straight line)
  let drivingRoute: DrivingRoute;
  try {
    drivingRoute = await getDrivingRoute(originCoords, destCoords);
  } catch (err) {
    if (err instanceof RoutingError) {
      const status = err.code === "no_route" ? 422 : 503;
      return res.status(status).json({
        error:
          err.code === "no_route"
            ? err.message
            : "Couldn't get a driving route right now. Please try again in a minute.",
        code: `routing_${err.code}`
      });
    }
    return res.status(503).json({ error: "Couldn't get a driving route right now. Please try again in a minute.", code: "routing_unavailable" });
  }

  // 2. Real Superchargers along that route (never invented)
  let verifiedStations: ChargingStation[];
  try {
    verifiedStations = await getStationsAlongRoute(drivingRoute);
  } catch (err) {
    const code = err instanceof StationDataError ? err.code : "unavailable";
    return res.status(503).json({
      error: "Couldn't load charger data right now. Please try again in a minute.",
      code: `stations_${code}`
    });
  }

  const routeGeometry = {
    coordinates: drivingRoute.coordinates,
    distanceMiles: drivingRoute.distanceMiles,
    durationMinutes: drivingRoute.durationMinutes
  };

  const effectiveStationsForPlan = verifiedStations.filter(s => {
    if (filterPnC && !s.plugAndCharge) return false;
    if (filterNacsOnly && s.connectorType !== 'NACS') return false;
    if (typeof minPowerKw === 'number' && s.speedKw < minPowerKw) return false;
    return true;
  });

  const {
    DEFAULT_BZ_MODEL,
    DEFAULT_WEATHER_ADJUSTMENT,
    getWeatherAdjustmentDetails,
    getDrivingModeLabel
  } = await import("../data/toyotaModels");
  const { calculateRouteChargeTelemetry } = await import("../utils/routeCalculator");
  const { detectCanadaUsBorderCrossings } = await import("../utils/borderUtils");
  const { formatDistance } = await import("../utils/unitConverter");
  const { buildFallbackChargingTips } = await import("../utils/chargingTips");

  const activeSpecs = vehicleSpecs || DEFAULT_BZ_MODEL;
  const activeWeather = weatherAdjustment || DEFAULT_WEATHER_ADJUSTMENT;
  const weatherDetails = getWeatherAdjustmentDetails(activeWeather, activeSpecs.weatherCondition);

  const routeSummary = calculateRouteChargeTelemetry(
    initialSocPercent,
    originCoords,
    destCoords,
    effectiveStationsForPlan,
    activeSpecs,
    desiredDestSoc,
    normalizedTripType,
    Boolean(hasDestinationCharging),
    stopsPreference === undefined ? 'auto' : stopsPreference,
    activeWeather,
    Boolean(homeChargingActive),
    carRangeEstimate || null,
    routeGeometry
  );

  const chargerGaps = routeSummary.chargerGaps || [];
  const gapFacts =
    chargerGaps.length === 0
      ? "- Charger gaps: none"
      : `- Charger gaps (NO compatible Supercharger within range): ${chargerGaps
          .map(g => `${g.fromLabel === 'Start' ? origin : g.fromLabel} to ${g.toLabel === 'Destination' ? destination : g.toLabel} (${formatDistance(g.lengthMiles, normalizedUnit)})`)
          .join('; ')}`;

  const borderInfo = detectCanadaUsBorderCrossings(
    origin,
    destination,
    originCoords,
    destCoords,
    normalizedTripType
  );

  const usableKwh = activeSpecs.usableCapacityKwh || activeSpecs.batteryCapacityKwh;
  const totalDistanceText = formatDistance(routeSummary.totalDistanceMiles, normalizedUnit);
  const finalArrivalSoc =
    normalizedTripType === 'two-way'
      ? (routeSummary.returnArrivalSoc ?? routeSummary.destinationArrivalSoc)
      : routeSummary.destinationArrivalSoc;

  const stopFacts =
    routeSummary.stops.length === 0
      ? 'Stops: 0 charging stops (direct drive).'
      : routeSummary.stops
          .map((s, idx) => {
            const cappedKw = Math.min(s.station.speedKw, activeSpecs.maxChargeRateKw);
            return `Stop ${idx + 1} (${s.legType || 'outbound'}): ${s.station.name} at ${formatDistance(s.distanceFromOriginMiles, normalizedUnit)}, arrive ${s.arrivalSoc}%, charge to ${s.targetDepartureSoc}% (${s.estimatedChargeMinutes} min, up to ${cappedKw} kW, ${s.station.plugAndCharge ? 'Plug and Charge' : 'Needs Tesla app'})`;
          })
          .join('\n');

  const client = getGeminiClient();
  let explanation = "";
  let aiSource: 'gemini' | 'corridor-fallback' = 'corridor-fallback';

  const usingCarEstimate = Boolean(
    routeSummary.usingCarRangeEstimate && routeSummary.carRangeConsumptionKwhPer100Km
  );
  const carDrivingLabel = routeSummary.carRangeDrivingMode
    ? getDrivingModeLabel(routeSummary.carRangeDrivingMode)
    : 'Mixed (+5%)';

  const prompt = `
Computed trip facts (AUTHORITATIVE — DO NOT RECALCULATE OR CHANGE ANY NUMBER):
- Vehicle: Toyota ${activeSpecs.model} (${activeSpecs.trim}), battery ${activeSpecs.batteryCapacityKwh} kWh total / ${usableKwh} kWh usable, peak ${activeSpecs.maxChargeRateKw} kW DC
- Trip: ${normalizedTripType === 'two-way' ? `Round trip (${origin} -> ${destination} -> ${origin})` : `One-way (${origin} -> ${destination})`}
- Total distance: ${totalDistanceText}
- Starting battery: ${routeSummary.startingSoc}%
${normalizedTripType === 'two-way' ? `- Turnaround arrival at ${destination}: ${routeSummary.destinationArrivalSoc}%\n` : ''}- Final arrival battery: ${finalArrivalSoc}% (goal ${routeSummary.targetDestinationSoc}%)
- Charging stops count: ${routeSummary.stops.length}
- Total charging time: ${routeSummary.totalChargeMinutes} min
${stopFacts}
- Consumption basis: ${
  usingCarEstimate
    ? `Using your car's range estimate (${routeSummary.carRangeConsumptionKwhPer100Km} kWh/100km, ${carDrivingLabel}; weather adjustment not applied)`
    : weatherDetails.isActive
      ? `Default vehicle range with weather adjustment (+${weatherDetails.consumptionIncreasePercent}% consumption)`
      : 'Default vehicle range (weather adjustment off)'
}
- Canada-US border crossings: ${borderInfo.crossingCount} (${borderInfo.totalBorderMinutes} min total border allowance, varies)
${gapFacts}

Task:
Write at most 3 short, practical charging and driving tips for this trip (for example: preconditioning before the stop, border tip if crossing border, cold-weather tip if default weather adjustment is active, or noting that the plan uses the car's range estimate when active).
Strict rules:
1. Use ONLY the exact computed numbers above whenever mentioning kWh, kWh/100km, distance, SoC percentages, or charge minutes. NEVER recalculate, estimate different numbers, or invent stall counts.
2. ${usingCarEstimate ? "Explicitly mention in one brief phrase that this plan uses your car's range estimate." : "Follow the consumption basis above accurately."}
3. ${chargerGaps.length > 0 ? "There IS a charger gap: your FIRST sentence must warn about it using the exact place names above, and suggest charging higher before it or using a CCS/Level 2 charger. Never suggest a Supercharger that is not listed above." : "Only mention charger names that appear in the stops above."}
4. Maximum 3 short sentences, plain text only (no bullets, no markdown, no headings).
`;

  const cachedTips = readTipsCache(prompt);
  if (cachedTips) {
    explanation = cachedTips.text;
    aiSource = cachedTips.source;
  }

  if (client && !cachedTips) {
    try {

      const responseSchema = {
        type: Type.OBJECT,
        properties: {
          routeExplanation: {
            type: Type.STRING,
            description: "Up to 3 short, practical EV charging sentences using ONLY the exact provided numbers."
          }
        },
        required: ["routeExplanation"]
      };

      const isTransientError = (err: any) => {
        const msg = String(err?.message || err || '');
        const code = err?.status || err?.code || err?.error?.code;
        return (
          code === 503 ||
          code === 429 ||
          code === 408 ||
          code === 504 ||
          msg.includes('503') ||
          msg.includes('429') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('quota') ||
          msg.includes('Resource has been exhausted') ||
          msg.includes('timed out') ||
          msg.includes('timeout')
        );
      };

      const geminiStartedAt = Date.now();
      const overBudget = () => Date.now() - geminiStartedAt > GEMINI_TIME_BUDGET_MS;

      for (const modelName of GEMINI_MODELS) {
        if (overBudget()) break;
        let attempts = 0;
        const maxAttempts = 2;
        let succeeded = false;

        while (attempts < maxAttempts && !overBudget()) {
          attempts++;
          try {
            const result = await client.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                responseMimeType: "application/json",
                responseSchema,
                systemInstruction: "You give brief, practical EV road-trip charging tips. Never alter or recalculate any numbers provided by the planner, and never output more than 3 short sentences."
              }
            });

            const text = result.text || "";
            if (text) {
              const parsed = JSON.parse(text);
              if (parsed.routeExplanation && typeof parsed.routeExplanation === 'string') {
                explanation = parsed.routeExplanation.trim();
                aiSource = 'gemini';
                succeeded = true;
                break;
              }
            }
          } catch (err: any) {
            const transient = isTransientError(err);
            if (transient && attempts < maxAttempts) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            break;
          }
        }

        if (succeeded && explanation) {
          break;
        }
      }
    } catch {
      // Gracefully fall back to deterministic tips
    }
  }

  if (!explanation) {
    explanation = buildFallbackChargingTips({
      origin,
      destination,
      routeSummary,
      specs: activeSpecs,
      distanceUnit: normalizedUnit,
      borderInfo,
      weatherAdjustment: activeWeather
    });
    aiSource = 'corridor-fallback';
  }

  if (!cachedTips) {
    writeTipsCache(prompt, explanation, aiSource);
  }

  return res.status(200).json({
    explanation,
    originCoords,
    destCoords,
    route: {
      coordinates: drivingRoute.coordinates,
      distanceMiles: drivingRoute.distanceMiles,
      durationMinutes: drivingRoute.durationMinutes,
      provider: drivingRoute.provider
    },
    stations: verifiedStations,
    chargerGaps,
    stationSource: "nrel",
    source: aiSource
  });
}

// Handler for real route elevation lookup (Google Maps Elevation API if key configured, else Open-Meteo)
export async function elevationHandler(req: any, res: any) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  let body: any = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  body = body || {};

  const rawPoints = body.points;
  if (!Array.isArray(rawPoints) || rawPoints.length === 0 || rawPoints.length > 500) {
    return res.status(400).json({ error: 'Between 1 and 500 coordinate points are required.' });
  }

  const points: Array<{ lat: number; lng: number }> = [];
  for (const pt of rawPoints) {
    const lat = Number(pt?.lat);
    const lng = Number(pt?.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Invalid coordinate point.' });
    }
    points.push({ lat, lng });
  }

  const rawMapsKey = (process.env.GOOGLE_MAPS_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  const hasMapsKey = Boolean(rawMapsKey && rawMapsKey !== 'MY_GOOGLE_MAPS_API_KEY');
  const BATCH_SIZE = 100;

  const fetchBatchWithGoogle = async (batch: Array<{ lat: number; lng: number }>): Promise<number[] | null> => {
    if (!hasMapsKey) return null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const locations = batch.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join('|');
      const url = `https://maps.googleapis.com/maps/api/elevation/json?locations=${encodeURIComponent(locations)}&key=${encodeURIComponent(rawMapsKey)}`;
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!response.ok) return null;
      const data = await response.json();
      if (data?.status !== 'OK' || !Array.isArray(data?.results) || data.results.length !== batch.length) {
        return null;
      }
      const elevations = data.results.map((r: any) => Number(r?.elevation));
      if (elevations.some((v: number) => !Number.isFinite(v))) return null;
      return elevations;
    } catch {
      return null;
    }
  };

  const fetchBatchWithOpenMeteo = async (batch: Array<{ lat: number; lng: number }>): Promise<number[] | null> => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const latitudes = batch.map(p => p.lat.toFixed(5)).join(',');
      const longitudes = batch.map(p => p.lng.toFixed(5)).join(',');
      const url = `https://api.open-meteo.com/v1/elevation?latitude=${latitudes}&longitude=${longitudes}`;
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'bZ-planner/1.0' }
      });
      clearTimeout(timeoutId);
      if (!response.ok) return null;
      const data = await response.json();
      if (!Array.isArray(data?.elevation) || data.elevation.length !== batch.length) {
        return null;
      }
      const elevations = data.elevation.map((v: any) => Number(v));
      if (elevations.some((v: number) => !Number.isFinite(v))) return null;
      return elevations;
    } catch {
      return null;
    }
  };

  const allElevations: number[] = [];
  let source: 'google-maps' | 'open-meteo' = 'open-meteo';

  for (let i = 0; i < points.length; i += BATCH_SIZE) {
    const batch = points.slice(i, i + BATCH_SIZE);
    let batchElevations: number[] | null = null;

    if (hasMapsKey) {
      batchElevations = await fetchBatchWithGoogle(batch);
      if (batchElevations) {
        source = 'google-maps';
      }
    }

    if (!batchElevations) {
      batchElevations = await fetchBatchWithOpenMeteo(batch);
      if (batchElevations) {
        source = 'open-meteo';
      }
    }

    if (!batchElevations) {
      return res.status(502).json({ error: 'Elevation unavailable' });
    }

    allElevations.push(...batchElevations);
  }

  return res.status(200).json({
    elevations: allElevations,
    source
  });
}
