import {
  ChargingStation,
  LatLng,
  VehicleSpecs,
  WeatherAdjustmentConfig,
  CarRangeEstimateInput,
  RecentDrivingMode
} from '../types';
import { getEffectiveConsumptionAndRange, getWeatherAdjustmentDetails } from '../data/toyotaModels';
import {
  buildRouteIndex,
  findChargingGaps,
  projectOntoRoute,
  RouteGap,
  RouteGeometryIndex,
  RouteProjection
} from './routeGeometry';

export type TripType = 'one-way' | 'two-way';
export type StopsPreference = 'auto' | number;

const MIN_POINT_SOC = 10;
const PREFERRED_ARRIVAL_SOC = 20;
const FAST_CHARGE_CAP_SOC = 80;
const MAX_CHARGE_CAP_SOC = 95;
const NEAR_DEST_MILES = 10; // ~16 km around turnaround/destination

export interface CalculatedStationStop {
  station: ChargingStation;
  stopIndex: number;
  legType?: 'outbound' | 'return';
  distanceFromPrevMiles: number;
  distanceFromOriginMiles: number;
  arrivalSoc: number;
  targetDepartureSoc: number;
  chargeNeededPercent: number;
  estimatedChargeMinutes: number;
  arrivalWarning: boolean;
  arrivalCritical: boolean;
  above80Note?: string;
  stopReason?: string;
}

export interface RouteChargeSummary {
  startingSoc: number;
  targetDestinationSoc: number;
  destinationArrivalSoc: number;
  returnArrivalSoc?: number;
  totalDistanceMiles: number;
  totalChargeMinutes: number;
  stops: CalculatedStationStop[];
  outboundStops: CalculatedStationStop[];
  returnStops: CalculatedStationStop[];
  hasLowSocWarning: boolean;
  cannotCompleteSafely: boolean;
  lowestPointSoc: number;
  criticalStopIndex: number | null;
  recommendedMinStartingSoc: number;
  isDirectRoute: boolean;
  directDistanceMiles: number;
  directSocUsed: number;
  directArrivalSoc: number;
  tripType: TripType;
  turnaroundDestinationSoc?: number;
  hasDestinationCharging?: boolean;
  destinationChargeAddedSoc?: number;
  stopsPreference: StopsPreference;
  plannedStopCount: number;
  stopsPreferenceNote?: string;
  effectiveRangeMiles: number;
  consumptionPenaltyPercent: number;
  rangeAdjustmentExplanation: string;
  homeChargingActive?: boolean;
  droppedNearHomeStopForGoal?: boolean;
  droppedNearDestStopForGoal?: boolean;
  usingCarRangeEstimate?: boolean;
  carRangeConsumptionKwhPer100Km?: number | null;
  carRangeDrivingMode?: RecentDrivingMode;
  /** True when distances were measured along a real driving route. */
  usesRoadRoute?: boolean;
  /** Driving time from the routing provider (one way), when a road route was used. */
  routeDurationMinutes?: number;
  /** Stretches with no compatible charger that are longer than the car can drive. */
  chargerGaps?: RouteGap[];
}

/** A real driving route from the routing provider. */
export interface RouteGeometryInput {
  coordinates: LatLng[];
  distanceMiles: number;
  durationMinutes?: number;
}

// -----------------------------------------------------------------------------
// Road-route context
// While a plan is being computed for a real driving route, every distance the
// engine asks for is measured along that route (plus the detour off it)
// instead of a straight line. The engine is synchronous, so a module-level
// context set and restored around each call is safe.
// -----------------------------------------------------------------------------
const MAX_OFF_ROUTE_MILES = 8;

interface ActiveRouteContext {
  index: RouteGeometryIndex;
  cache: Map<string, RouteProjection>;
}

let activeRoute: ActiveRouteContext | null = null;

function projectOnActiveRoute(p: LatLng): RouteProjection | null {
  if (!activeRoute) return null;
  const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
  let hit = activeRoute.cache.get(key);
  if (!hit) {
    hit = projectOntoRoute(activeRoute.index, p);
    activeRoute.cache.set(key, hit);
  }
  return hit;
}

/**
 * Distance in miles between two points.
 * - During a road-route plan: miles along the route between the two points,
 *   plus each point's detour off the route.
 * - Otherwise: straight-line distance x 1.25 (rough estimate, legacy).
 */
export function getDistanceMiles(p1: LatLng, p2: LatLng): number {
  if (p1.lat === p2.lat && p1.lng === p2.lng) return 0;
  if (activeRoute) {
    const a = projectOnActiveRoute(p1);
    const b = projectOnActiveRoute(p2);
    if (a && b && a.offRouteMiles <= MAX_OFF_ROUTE_MILES && b.offRouteMiles <= MAX_OFF_ROUTE_MILES) {
      return Math.max(1, Math.round(Math.abs(a.alongMiles - b.alongMiles) + a.offRouteMiles + b.offRouteMiles));
    }
  }
  const R = 3958.8;
  const dLat = (p2.lat - p1.lat) * Math.PI / 180;
  const dLng = (p2.lng - p1.lng) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.max(1, Math.round(R * c * 1.25));
}

/**
 * Estimates DC fast-charging duration using the Toyota bZ / bZ4X tapered charging curve.
 */
export function calculateBzChargeMinutes(
  startSoc: number,
  endSoc: number,
  stationSpeedKw: number,
  specs: VehicleSpecs,
  weatherAdjustment?: WeatherAdjustmentConfig
): number {
  const from = Math.max(0, Math.min(100, startSoc));
  const to = Math.max(0, Math.min(100, endSoc));
  if (to <= from) return 0;

  const usableKwh = specs.usableCapacityKwh || specs.batteryCapacityKwh || 71.4;
  const peakKw = Math.max(25, Math.min(stationSpeedKw || 150, specs.maxChargeRateKw || 150));

  const bands: { min: number; max: number; factor: number }[] = [
    { min: 0, max: 50, factor: 0.92 },
    { min: 50, max: 70, factor: 0.70 },
    { min: 70, max: 80, factor: 0.48 },
    { min: 80, max: 90, factor: 0.28 },
    { min: 90, max: 100, factor: 0.15 }
  ];

  let totalHours = 0;
  for (const band of bands) {
    const overlapStart = Math.max(from, band.min);
    const overlapEnd = Math.min(to, band.max);
    if (overlapEnd > overlapStart) {
      const kwhInBand = ((overlapEnd - overlapStart) / 100) * usableKwh;
      const avgKw = peakKw * band.factor;
      totalHours += kwhInBand / avgKw;
    }
  }

  const weatherDetails = getWeatherAdjustmentDetails(weatherAdjustment, specs.weatherCondition);
  const coldWeatherMultiplier = weatherDetails.isActive ? 1.15 : 1;

  return Math.max(1, Math.round(totalHours * 60 * coldWeatherMultiplier));
}

/**
 * Filters and orders stations along a directed highway corridor,
 * including chargers within ~15 km (~10 miles) of the destination/turnaround.
 */
export function filterStationsAlongCorridor(
  from: LatLng,
  to: LatLng,
  stationList: ChargingStation[],
  maxCrossTrackMiles?: number
): ChargingStation[] {
  if (!Array.isArray(stationList) || stationList.length === 0 || !from || !to) return [];

  if (activeRoute) {
    return filterStationsAlongActiveRoute(from, to, stationList);
  }

  const dx = to.lng - from.lng;
  const dy = to.lat - from.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return [];

  const totalDist = getDistanceMiles(from, to);
  const effectiveMaxCrossTrack = maxCrossTrackMiles ?? Math.min(125, Math.max(50, Math.round(totalDist * 0.085)));

  const candidates = stationList.map(station => {
    const sx = station.position.lng - from.lng;
    const sy = station.position.lat - from.lat;
    const proj = (sx * dx + sy * dy) / lenSq;

    const clampedProj = Math.max(0, Math.min(1, proj));
    const closestPoint: LatLng = {
      lat: from.lat + clampedProj * dy,
      lng: from.lng + clampedProj * dx
    };
    const crossTrackMiles = getDistanceMiles(station.position, closestPoint);
    const distFromOrigin = getDistanceMiles(from, station.position);
    const distToDest = getDistanceMiles(station.position, to);

    return {
      station,
      proj,
      crossTrackMiles,
      distFromOrigin,
      distToDest
    };
  });

  // Include stations along the travel vector (0.02..0.98) OR near the destination/turnaround (<= 10 mi / ~16 km)
  const forwardOrNearDest = candidates.filter(c => {
    const inCorridor = c.proj >= 0.02 && c.proj <= 0.98 && c.crossTrackMiles <= effectiveMaxCrossTrack;
    const nearTurnaround =
      c.distToDest <= NEAR_DEST_MILES &&
      c.distToDest >= 1 &&
      c.distFromOrigin >= Math.min(6, Math.floor(totalDist * 0.25)) &&
      c.proj >= 0.02;
    return inCorridor || nearTurnaround;
  });

  let corridorMatches = forwardOrNearDest;

  if (corridorMatches.length === 0) {
    corridorMatches = candidates.filter(
      c => c.proj >= 0.02 && c.proj <= 0.98 && c.crossTrackMiles <= Math.min(130, effectiveMaxCrossTrack + 40)
    );
  }

  corridorMatches.sort((a, b) => a.proj - b.proj);

  const seen = new Set<string>();
  const deduped: ChargingStation[] = [];
  for (const c of corridorMatches) {
    if (!seen.has(c.station.id)) {
      seen.add(c.station.id);
      deduped.push(c.station);
    }
  }
  return deduped;
}

/**
 * Road-route version of the corridor filter: keeps stations close to the
 * route that lie between `from` and `to`, ordered in the direction of travel.
 */
function filterStationsAlongActiveRoute(
  from: LatLng,
  to: LatLng,
  stationList: ChargingStation[]
): ChargingStation[] {
  const pf = projectOnActiveRoute(from);
  const pt = projectOnActiveRoute(to);
  if (!pf || !pt) return [];
  const direction = pt.alongMiles >= pf.alongMiles ? 1 : -1;
  const low = Math.min(pf.alongMiles, pt.alongMiles);
  const high = Math.max(pf.alongMiles, pt.alongMiles);

  const matches = stationList
    .map(station => ({ station, proj: projectOnActiveRoute(station.position)! }))
    .filter(({ station, proj }) => {
      if (!proj || proj.offRouteMiles > MAX_OFF_ROUTE_MILES) return false;
      const between = proj.alongMiles > low + 0.5 && proj.alongMiles < high - 0.5;
      const nearEnd =
        getDistanceMiles(station.position, to) <= NEAR_DEST_MILES &&
        getDistanceMiles(station.position, from) >= 6;
      return between || nearEnd;
    })
    .sort((a, b) => (a.proj.alongMiles - b.proj.alongMiles) * direction);

  const seen = new Set<string>();
  const deduped: ChargingStation[] = [];
  for (const m of matches) {
    if (!seen.has(m.station.id)) {
      seen.add(m.station.id);
      deduped.push(m.station);
    }
  }
  return deduped;
}

export function sortStationsAlongVector(from: LatLng, to: LatLng, stationList: ChargingStation[]): ChargingStation[] {
  const corridorFiltered = filterStationsAlongCorridor(from, to, stationList);
  if (corridorFiltered.length > 0) {
    return corridorFiltered;
  }

  const dx = to.lng - from.lng;
  const dy = to.lat - from.lat;
  const lenSq = dx * dx + dy * dy;
  return [...stationList].sort((a, b) => {
    if (lenSq === 0) {
      return getDistanceMiles(from, a.position) - getDistanceMiles(from, b.position);
    }
    const projA = ((a.position.lng - from.lng) * dx + (a.position.lat - from.lat) * dy) / lenSq;
    const projB = ((b.position.lng - from.lng) * dx + (b.position.lat - from.lat) * dy) / lenSq;
    return projA - projB;
  });
}

function pickEvenlySpacedStations(stations: ChargingStation[], count: number): ChargingStation[] {
  if (count <= 0 || stations.length === 0) return [];
  if (count >= stations.length) return [...stations];
  if (count === 1) {
    const midIndex = Math.floor(stations.length / 2);
    return [stations[midIndex]];
  }

  const selected: ChargingStation[] = [];
  const step = (stations.length - 1) / (count - 1);
  const usedIndices = new Set<number>();

  for (let i = 0; i < count; i++) {
    const targetIdx = Math.min(stations.length - 1, Math.max(0, Math.round(i * step)));
    if (!usedIndices.has(targetIdx)) {
      selected.push(stations[targetIdx]);
      usedIndices.add(targetIdx);
    } else {
      let found = false;
      for (let offset = 1; offset < stations.length; offset++) {
        const left = targetIdx - offset;
        const right = targetIdx + offset;
        if (left >= 0 && !usedIndices.has(left)) {
          selected.push(stations[left]);
          usedIndices.add(left);
          found = true;
          break;
        }
        if (right < stations.length && !usedIndices.has(right)) {
          selected.push(stations[right]);
          usedIndices.add(right);
          found = true;
          break;
        }
      }
      if (!found && selected.length < stations.length) {
        selected.push(stations[targetIdx]);
      }
    }
  }

  return selected;
}

/**
 * Picks a single best reachable station along the corridor to top up to targetDestSoc (+5% buffer),
 * preferring stations that keep charge-to <= 80% while keeping arrival >= 20%.
 */
function pickMinimalDetourTopUpStation(
  origin: LatLng,
  destination: LatLng,
  corridorStations: ChargingStation[],
  startingSoc: number,
  targetDestSoc: number,
  socPerMile: number,
  allowAbove80: boolean = true
): ChargingStation | null {
  if (corridorStations.length === 0) return null;

  const candidates = corridorStations
    .map(station => {
      const distFromOrigin = Math.max(1, getDistanceMiles(origin, station.position));
      const distToDest = Math.max(1, getDistanceMiles(station.position, destination));
      const arrivalSoc = startingSoc - distFromOrigin * socPerMile;
      const neededChargeTo = Math.ceil(distToDest * socPerMile + targetDestSoc + 5);
      const canFinishAt80 = (FAST_CHARGE_CAP_SOC - distToDest * socPerMile) >= targetDestSoc;
      const canFinishAtMax = (MAX_CHARGE_CAP_SOC - distToDest * socPerMile) >= targetDestSoc;
      const arrivalAtLeast20 = arrivalSoc >= PREFERRED_ARRIVAL_SOC;
      const tier =
        arrivalAtLeast20 && canFinishAt80
          ? 0
          : arrivalAtLeast20
            ? 1
            : canFinishAt80
              ? 2
              : 3;
      return {
        station,
        distFromOrigin,
        distToDest,
        totalDist: distFromOrigin + distToDest,
        arrivalSoc,
        neededChargeTo,
        canFinishAt80,
        canFinishAtMax,
        tier
      };
    })
    .filter(c => {
      if (c.arrivalSoc < MIN_POINT_SOC) return false;
      if (c.neededChargeTo <= Math.round(c.arrivalSoc)) return false;
      return allowAbove80 ? c.canFinishAtMax : c.canFinishAt80;
    });

  if (candidates.length === 0) return null;

  // Tiebreaker: prefer keeping charge-to <= 80% AND arrival >= 20%, then minimal detour,
  // then lower charge-to target (later valid charger along corridor)
  candidates.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    const distDiff = a.totalDist - b.totalDist;
    if (Math.abs(distDiff) > 5) return distDiff;
    if (a.neededChargeTo !== b.neededChargeTo) return a.neededChargeTo - b.neededChargeTo;
    return a.arrivalSoc - b.arrivalSoc;
  });

  return candidates[0].station;
}

/**
 * Selects optimal charging stops along the corridor stations while strictly enforcing
 * the 10% SoC floor at every point and preferring <= 80% charge targets with >= 20% arrivals.
 */
function selectOptimalCorridorStops(
  origin: LatLng,
  destination: LatLng,
  corridorStations: ChargingStation[],
  startingSoc: number,
  targetDestSoc: number,
  socPerMile: number,
  stopsPreference: StopsPreference
): { activeStations: ChargingStation[]; preferenceNote: string } {
  const oneWayDistanceMiles = getDistanceMiles(origin, destination);
  const directArrivalSoc = Math.round(startingSoc - oneWayDistanceMiles * socPerMile);

  if (stopsPreference === 0 || corridorStations.length === 0) {
    return {
      activeStations: [],
      preferenceNote: directArrivalSoc >= targetDestSoc && directArrivalSoc >= MIN_POINT_SOC
        ? 'Direct route optimal (no charging stops needed)'
        : 'No usable chargers matched along corridor'
    };
  }

  if (typeof stopsPreference === 'number' && stopsPreference > 0) {
    const k = Math.min(corridorStations.length, stopsPreference);
    const chosen = pickEvenlySpacedStations(corridorStations, k);
    return {
      activeStations: chosen,
      preferenceNote: `${chosen.length} stop${chosen.length !== 1 ? 's' : ''} selected`
    };
  }

  // 1. Direct check
  if (directArrivalSoc >= targetDestSoc && directArrivalSoc >= MIN_POINT_SOC) {
    return {
      activeStations: [],
      preferenceNote: 'Auto: Direct route optimal (no charging stops needed)'
    };
  }

  // 2. Single-stop check: prefer <= 80% charge-to while keeping arrival >= 20%
  const oneStop = pickMinimalDetourTopUpStation(
    origin,
    destination,
    corridorStations,
    startingSoc,
    targetDestSoc,
    socPerMile,
    true
  );
  if (oneStop) {
    return {
      activeStations: [oneStop],
      preferenceNote: 'Auto: 1 optimal stop selected'
    };
  }

  // 3. Multi-stop battery reachability simulation (capped at 80% unless > 80% is truly required)
  const selected: ChargingStation[] = [];
  let currentPos = origin;
  let currentSoc = startingSoc;
  let remainingStations = [...corridorStations];

  const MAX_STOPS = Math.max(8, Math.min(24, Math.ceil(oneWayDistanceMiles / 80)));
  while (selected.length < MAX_STOPS) {
    const distToDest = getDistanceMiles(currentPos, destination);
    const socToDest = distToDest * socPerMile;

    if (currentSoc - socToDest >= targetDestSoc && currentSoc - socToDest >= MIN_POINT_SOC) {
      break;
    }

    const minFromCurrent = Math.min(8, Math.max(1, Math.floor(distToDest * 0.1)));
    const stationsAhead = remainingStations.filter(s => {
      const dFromCurrent = getDistanceMiles(currentPos, s.position);
      const dToDest = getDistanceMiles(s.position, destination);
      return dFromCurrent >= minFromCurrent && dToDest >= 1 && dToDest < distToDest;
    });

    if (stationsAhead.length === 0) {
      break;
    }

    const reachable = stationsAhead
      .map(s => {
        const dist = getDistanceMiles(currentPos, s.position);
        const dToDest = getDistanceMiles(s.position, destination);
        const arrival = currentSoc - dist * socPerMile;
        return { station: s, dist, dToDest, arrival };
      })
      .filter(item => item.arrival >= MIN_POINT_SOC);

    if (reachable.length === 0) {
      // No station is reachable without dropping below 10% — do not fabricate fake stations
      break;
    }

    // Check if any reachable station can finish within <= 80%
    const canCompleteAt80 = reachable.filter(item => {
      const socNeeded = item.dToDest * socPerMile;
      return (FAST_CHARGE_CAP_SOC - socNeeded) >= targetDestSoc;
    });

    let chosenStation: ChargingStation;
    let chosenItem: typeof reachable[0];

    if (canCompleteAt80.length > 0) {
      const canCompleteAt80With20 = canCompleteAt80.filter(item => item.arrival >= PREFERRED_ARRIVAL_SOC);
      const pool = canCompleteAt80With20.length > 0 ? canCompleteAt80With20 : canCompleteAt80;
      pool.sort((a, b) => {
        const scoreA = a.dist + a.dToDest + Math.abs(a.arrival - 25) * 0.5;
        const scoreB = b.dist + b.dToDest + Math.abs(b.arrival - 25) * 0.5;
        return scoreA - scoreB;
      });
      chosenItem = pool[0];
      chosenStation = chosenItem.station;
    } else {
      // Pick the furthest progress reachable station keeping arrival >= 20% whenever possible
      reachable.sort((a, b) => {
        if (a.arrival >= PREFERRED_ARRIVAL_SOC && b.arrival >= PREFERRED_ARRIVAL_SOC) {
          return a.dToDest - b.dToDest;
        }
        if (a.arrival >= PREFERRED_ARRIVAL_SOC) return -1;
        if (b.arrival >= PREFERRED_ARRIVAL_SOC) return 1;
        return a.dToDest - b.dToDest;
      });

      const bestForward = reachable[0];
      // Check if there are stations closer to destination reachable after charging to 80% at bestForward
      const furtherStationsReachableAt80 = remainingStations.some(s => {
        if (s.id === bestForward.station.id) return false;
        const dToDest = getDistanceMiles(s.position, destination);
        const dFromBest = getDistanceMiles(bestForward.station.position, s.position);
        return dToDest < bestForward.dToDest && (FAST_CHARGE_CAP_SOC - dFromBest * socPerMile) >= PREFERRED_ARRIVAL_SOC;
      });

      const canCompleteAt95 = reachable.filter(item => (MAX_CHARGE_CAP_SOC - item.dToDest * socPerMile) >= targetDestSoc);

      if (!furtherStationsReachableAt80 && canCompleteAt95.length > 0) {
        canCompleteAt95.sort((a, b) => {
          const a20 = a.arrival >= PREFERRED_ARRIVAL_SOC ? 0 : 1;
          const b20 = b.arrival >= PREFERRED_ARRIVAL_SOC ? 0 : 1;
          if (a20 !== b20) return a20 - b20;
          return (a.dist + a.dToDest) - (b.dist + b.dToDest);
        });
        chosenItem = canCompleteAt95[0];
        chosenStation = chosenItem.station;
      } else {
        chosenItem = bestForward;
        chosenStation = bestForward.station;
      }
    }

    selected.push(chosenStation);

    const arrivalSoc = Math.round(chosenItem.arrival);
    const remainingDist = chosenItem.dToDest;
    const socNeededToDest = remainingDist * socPerMile;

    let nextDeparture: number;
    if (socNeededToDest + targetDestSoc + 5 <= FAST_CHARGE_CAP_SOC) {
      nextDeparture = Math.max(arrivalSoc + 1, Math.ceil(socNeededToDest + targetDestSoc + 5));
    } else if (socNeededToDest + targetDestSoc <= FAST_CHARGE_CAP_SOC) {
      nextDeparture = FAST_CHARGE_CAP_SOC;
    } else {
      // Check if there's an intermediate stop ahead we can reach at <= 80%
      const nextStopsAhead = remainingStations.filter(s => {
        const d = getDistanceMiles(s.position, destination);
        return s.id !== chosenStation.id && d >= 1 && d < remainingDist;
      });
      const canReachNextAt80 = nextStopsAhead.some(
        s => (FAST_CHARGE_CAP_SOC - getDistanceMiles(chosenStation.position, s.position) * socPerMile) >= MIN_POINT_SOC
      );
      if (canReachNextAt80) {
        nextDeparture = FAST_CHARGE_CAP_SOC;
      } else if (socNeededToDest + targetDestSoc + 5 <= MAX_CHARGE_CAP_SOC) {
        nextDeparture = Math.min(MAX_CHARGE_CAP_SOC, Math.max(arrivalSoc + 1, Math.ceil(socNeededToDest + targetDestSoc + 5)));
      } else {
        nextDeparture = MAX_CHARGE_CAP_SOC;
      }
    }

    currentPos = chosenStation.position;
    currentSoc = Math.min(MAX_CHARGE_CAP_SOC, nextDeparture);

    remainingStations = remainingStations.filter(s => {
      return s.id !== chosenStation.id && getDistanceMiles(s.position, destination) < remainingDist;
    });
  }

  return {
    activeStations: selected,
    preferenceNote: `Auto: ${selected.length} optimal stop${selected.length !== 1 ? 's' : ''} planned`
  };
}

/**
 * Builds validated stops for a directed leg, capping charge-to at 80% unless >80% is truly required.
 * Prunes any unnecessary stop where targetDepartureSoc <= arrivalSoc or chargeMinutes === 0.
 */
function buildValidatedLegStops(params: {
  startPos: LatLng;
  endPos: LatLng;
  candidateStations: ChargingStation[];
  startSoc: number;
  endGoalSoc: number;
  extraRemainingDistAfterEnd?: number;
  capFinalStopAt80?: boolean;
  socPerMile: number;
  specs: VehicleSpecs;
  weatherAdjustment?: WeatherAdjustmentConfig;
  legType: 'outbound' | 'return';
  initialCumulativeDistance: number;
  initialStopIndex: number;
}): {
  stops: CalculatedStationStop[];
  endArrivalSoc: number;
  legTotalDistanceMiles: number;
  endCumulativeDistance: number;
  nextStopIndex: number;
  lowestSocInLeg: number;
  criticalStopIndex: number | null;
} {
  const {
    startPos,
    endPos,
    candidateStations,
    startSoc,
    endGoalSoc,
    extraRemainingDistAfterEnd = 0,
    capFinalStopAt80 = false,
    socPerMile,
    specs,
    weatherAdjustment,
    legType,
    initialCumulativeDistance,
    initialStopIndex
  } = params;

  let active = [...candidateStations];

  while (active.length > 0) {
    const legDistances: number[] = [];
    let prev = startPos;
    for (const s of active) {
      legDistances.push(Math.max(1, getDistanceMiles(prev, s.position)));
      prev = s.position;
    }
    legDistances.push(Math.max(1, getDistanceMiles(prev, endPos)));

    const stops: CalculatedStationStop[] = [];
    let currentSoc = startSoc;
    let cumulativeDistance = initialCumulativeDistance;
    let stopCounter = initialStopIndex;
    let lowestSocInLeg = startSoc;
    let criticalStopIndex: number | null = null;
    let prunedIdx = -1;

    for (let i = 0; i < active.length; i++) {
      const station = active[i];
      const legDist = legDistances[i];
      cumulativeDistance += legDist;
      const arrivalSoc = Math.round(currentSoc - legDist * socPerMile);
      lowestSocInLeg = Math.min(lowestSocInLeg, arrivalSoc);
      const safeArrivalSoc = Math.max(0, arrivalSoc);

      const isFinalStop = i === active.length - 1;
      const nextLegDist = legDistances[i + 1];

      let targetDepartureSoc: number;
      let stopReason: string;

      if (isFinalStop) {
        const remainingDist = nextLegDist + extraRemainingDistAfterEnd;
        const neededSoc = Math.ceil(remainingDist * socPerMile + endGoalSoc + 5);
        const minToReachEnd = Math.ceil(nextLegDist * socPerMile + Math.max(MIN_POINT_SOC, endGoalSoc));
        if (capFinalStopAt80 && minToReachEnd <= FAST_CHARGE_CAP_SOC) {
          targetDepartureSoc = Math.min(FAST_CHARGE_CAP_SOC, neededSoc);
        } else {
          targetDepartureSoc = Math.min(MAX_CHARGE_CAP_SOC, neededSoc);
        }
        stopReason = legType === 'return'
          ? `Recharge to return home with ≥${endGoalSoc}%`
          : `Recharge for next segment`;
      } else {
        // Reach next stop with >= 20% whenever <= 80% charge allows, falling back above 80% only if needed
        const neededWith20Buffer = Math.ceil(nextLegDist * socPerMile + PREFERRED_ARRIVAL_SOC);
        const neededWith10Floor = Math.ceil(nextLegDist * socPerMile + MIN_POINT_SOC + 5);
        if (neededWith20Buffer <= FAST_CHARGE_CAP_SOC) {
          targetDepartureSoc = neededWith20Buffer;
        } else if (neededWith10Floor <= FAST_CHARGE_CAP_SOC) {
          targetDepartureSoc = FAST_CHARGE_CAP_SOC;
        } else {
          targetDepartureSoc = Math.min(MAX_CHARGE_CAP_SOC, neededWith20Buffer);
        }
        stopReason = 'Recharge to reach next stop with buffer';
      }

      if (targetDepartureSoc <= safeArrivalSoc) {
        prunedIdx = i;
        break;
      }

      const chargeNeededPercent = targetDepartureSoc - safeArrivalSoc;
      const estimatedChargeMinutes = calculateBzChargeMinutes(
        safeArrivalSoc,
        targetDepartureSoc,
        station.speedKw,
        specs,
        weatherAdjustment
      );

      if (estimatedChargeMinutes <= 0) {
        prunedIdx = i;
        break;
      }

      if (arrivalSoc <= 0 && criticalStopIndex === null) criticalStopIndex = stopCounter;

      stops.push({
        station,
        stopIndex: stopCounter++,
        legType,
        distanceFromPrevMiles: legDist,
        distanceFromOriginMiles: cumulativeDistance,
        arrivalSoc,
        targetDepartureSoc,
        chargeNeededPercent,
        estimatedChargeMinutes,
        arrivalWarning: arrivalSoc < MIN_POINT_SOC,
        arrivalCritical: arrivalSoc <= 0,
        above80Note: targetDepartureSoc > FAST_CHARGE_CAP_SOC
          ? `Needed to finish at ${endGoalSoc}% · charging slows above 80%`
          : undefined,
        stopReason
      });

      currentSoc = targetDepartureSoc;
    }

    if (prunedIdx !== -1) {
      active.splice(prunedIdx, 1);
      continue;
    }

    const lastLegDist = legDistances[legDistances.length - 1];
    cumulativeDistance += lastLegDist;
    const rawEndArrival = Math.round(currentSoc - lastLegDist * socPerMile);
    lowestSocInLeg = Math.min(lowestSocInLeg, rawEndArrival);
    const endArrivalSoc = Math.max(0, rawEndArrival);
    const legTotalDistanceMiles = legDistances.reduce((a, b) => a + b, 0);

    return {
      stops,
      endArrivalSoc,
      legTotalDistanceMiles,
      endCumulativeDistance: cumulativeDistance,
      nextStopIndex: stopCounter,
      lowestSocInLeg,
      criticalStopIndex
    };
  }

  const directDist = Math.max(1, getDistanceMiles(startPos, endPos));
  const rawEndArrival = Math.round(startSoc - directDist * socPerMile);
  return {
    stops: [],
    endArrivalSoc: Math.max(0, rawEndArrival),
    legTotalDistanceMiles: directDist,
    endCumulativeDistance: initialCumulativeDistance + directDist,
    nextStopIndex: initialStopIndex,
    lowestSocInLeg: Math.min(startSoc, rawEndArrival),
    criticalStopIndex: rawEndArrival < 0 ? initialStopIndex : null
  };
}

/**
 * Computes a safe recommended starting SoC that is strictly greater than current startingSoc
 * whenever the route encounters a sub-10% battery deficit.
 */
function computeRecommendedMinStartingSoc(
  currentStartingSoc: number,
  lowestRawSoc: number,
  firstLegDeficitSoc: number
): number {
  const deficit = Math.max(1, Math.ceil(MIN_POINT_SOC - Math.min(lowestRawSoc, firstLegDeficitSoc)));
  return Math.min(100, Math.max(currentStartingSoc + 5, currentStartingSoc + deficit));
}

function isWithin20KmOfPoint(a: LatLng, b: LatLng): boolean {
  return getDistanceMiles(a, b) * 1.609344 <= 20;
}

function calculateRouteChargeTelemetryCore(
  startingSoc: number,
  originCoords: LatLng | null,
  destCoords: LatLng | null,
  stations: ChargingStation[],
  specs: VehicleSpecs,
  targetDestinationSoc: number = 20,
  tripType: TripType = 'one-way',
  hasDestinationCharging: boolean = false,
  stopsPreference: StopsPreference = 'auto',
  weatherAdjustment?: WeatherAdjustmentConfig,
  homeChargingActive: boolean = false,
  carRangeEstimate?: CarRangeEstimateInput | null
): RouteChargeSummary {
  const safeStartingSoc = Math.min(100, Math.max(5, startingSoc));
  const safeTargetDestSoc = Math.min(95, Math.max(10, targetDestinationSoc));

  const {
    effectiveRangeMiles,
    consumptionPenaltyPercent,
    explanation: rangeAdjustmentExplanation,
    usingCarRangeEstimate,
    carRangeEvaluation
  } = getEffectiveConsumptionAndRange(
    specs,
    safeStartingSoc,
    weatherAdjustment,
    carRangeEstimate
  );
  const carRangeConsumptionKwhPer100Km = usingCarRangeEstimate
    ? carRangeEvaluation.roundedKwhPer100Km
    : null;
  const carRangeDrivingMode = usingCarRangeEstimate ? carRangeEvaluation.drivingMode : undefined;
  const socPerMile = 100 / Math.max(50, effectiveRangeMiles);

  if (!originCoords || !destCoords) {
    return {
      startingSoc: safeStartingSoc,
      targetDestinationSoc: safeTargetDestSoc,
      destinationArrivalSoc: safeStartingSoc,
      returnArrivalSoc: safeStartingSoc,
      totalDistanceMiles: 0,
      totalChargeMinutes: 0,
      stops: [],
      outboundStops: [],
      returnStops: [],
      hasLowSocWarning: false,
      cannotCompleteSafely: false,
      lowestPointSoc: safeStartingSoc,
      criticalStopIndex: null,
      recommendedMinStartingSoc: safeStartingSoc,
      isDirectRoute: true,
      directDistanceMiles: 0,
      directSocUsed: 0,
      directArrivalSoc: safeStartingSoc,
      tripType,
      hasDestinationCharging,
      stopsPreference,
      plannedStopCount: 0,
      stopsPreferenceNote: 'Awaiting route coordinates',
      effectiveRangeMiles,
      consumptionPenaltyPercent,
      rangeAdjustmentExplanation,
      homeChargingActive,
      droppedNearHomeStopForGoal: false,
      droppedNearDestStopForGoal: false,
      usingCarRangeEstimate,
      carRangeConsumptionKwhPer100Km,
      carRangeDrivingMode
    };
  }

  const oneWayDistanceMiles = getDistanceMiles(originCoords, destCoords);
  const totalTripDistanceMiles = tripType === 'two-way' ? oneWayDistanceMiles * 2 : oneWayDistanceMiles;
  const totalTripSocUsed = Math.round(totalTripDistanceMiles * socPerMile);
  const directArrivalSoc = Math.round(safeStartingSoc - totalTripDistanceMiles * socPerMile);

  // -------------------------------------------------------------
  // Case A: ONE-WAY TRIP
  // -------------------------------------------------------------
  if (tripType === 'one-way') {
    const corridorStations = filterStationsAlongCorridor(originCoords, destCoords, stations);
    const { activeStations, preferenceNote } = selectOptimalCorridorStops(
      originCoords,
      destCoords,
      corridorStations,
      safeStartingSoc,
      safeTargetDestSoc,
      socPerMile,
      stopsPreference
    );

    let validated = buildValidatedLegStops({
      startPos: originCoords,
      endPos: destCoords,
      candidateStations: activeStations,
      startSoc: safeStartingSoc,
      endGoalSoc: safeTargetDestSoc,
      socPerMile,
      specs,
      weatherAdjustment,
      legType: 'outbound',
      initialCumulativeDistance: 0,
      initialStopIndex: 0
    });

    const nearEndDropActive = homeChargingActive || hasDestinationCharging;
    let droppedNearHomeStopForGoal = false;
    let droppedNearDestStopForGoal = false;
    if (nearEndDropActive && stopsPreference === 'auto' && validated.stops.length > 0) {
      const lastStop = validated.stops[validated.stops.length - 1];
      if (isWithin20KmOfPoint(lastStop.station.position, destCoords)) {
        const simWithoutLast = buildValidatedLegStops({
          startPos: originCoords,
          endPos: destCoords,
          candidateStations: validated.stops.slice(0, -1).map(s => s.station),
          startSoc: safeStartingSoc,
          endGoalSoc: safeTargetDestSoc,
          socPerMile,
          specs,
          weatherAdjustment,
          legType: 'outbound',
          initialCumulativeDistance: 0,
          initialStopIndex: 0
        });
        if (simWithoutLast.lowestSocInLeg >= MIN_POINT_SOC && simWithoutLast.endArrivalSoc >= MIN_POINT_SOC) {
          validated = simWithoutLast;
          if (homeChargingActive) {
            droppedNearHomeStopForGoal = true;
          } else {
            droppedNearDestStopForGoal = true;
          }
        }
      }
    }

    const droppedAnyNearEndStop = droppedNearHomeStopForGoal || droppedNearDestStopForGoal;

    if (validated.stops.length === 0) {
      const lowestPoint = Math.min(safeStartingSoc, directArrivalSoc);
      const cannotCompleteSafely = lowestPoint < MIN_POINT_SOC;
      const isDirectSafe =
        !cannotCompleteSafely && (droppedAnyNearEndStop || directArrivalSoc >= safeTargetDestSoc);
      return {
        startingSoc: safeStartingSoc,
        targetDestinationSoc: safeTargetDestSoc,
        destinationArrivalSoc: Math.max(0, directArrivalSoc),
        totalDistanceMiles: oneWayDistanceMiles,
        totalChargeMinutes: 0,
        stops: [],
        outboundStops: [],
        returnStops: [],
        hasLowSocWarning: cannotCompleteSafely || (!droppedAnyNearEndStop && directArrivalSoc < safeTargetDestSoc),
        cannotCompleteSafely,
        lowestPointSoc: lowestPoint,
        criticalStopIndex: directArrivalSoc < 0 ? 0 : null,
        recommendedMinStartingSoc: computeRecommendedMinStartingSoc(safeStartingSoc, lowestPoint, directArrivalSoc),
        isDirectRoute: isDirectSafe,
        directDistanceMiles: oneWayDistanceMiles,
        directSocUsed: totalTripSocUsed,
        directArrivalSoc,
        tripType,
        hasDestinationCharging,
        stopsPreference,
        plannedStopCount: 0,
        stopsPreferenceNote: preferenceNote,
        effectiveRangeMiles,
        consumptionPenaltyPercent,
        rangeAdjustmentExplanation,
        homeChargingActive,
        droppedNearHomeStopForGoal,
        droppedNearDestStopForGoal,
        usingCarRangeEstimate,
        carRangeConsumptionKwhPer100Km,
        carRangeDrivingMode
      };
    }

    const totalChargeMinutes = validated.stops.reduce((sum, s) => sum + s.estimatedChargeMinutes, 0);
    const lowestPointSoc = validated.lowestSocInLeg;
    const cannotCompleteSafely = lowestPointSoc < MIN_POINT_SOC;

    return {
      startingSoc: safeStartingSoc,
      targetDestinationSoc: safeTargetDestSoc,
      destinationArrivalSoc: validated.endArrivalSoc,
      totalDistanceMiles: validated.legTotalDistanceMiles,
      totalChargeMinutes,
      stops: validated.stops,
      outboundStops: validated.stops,
      returnStops: [],
      hasLowSocWarning: cannotCompleteSafely || (!droppedAnyNearEndStop && validated.endArrivalSoc < safeTargetDestSoc),
      cannotCompleteSafely,
      lowestPointSoc,
      criticalStopIndex: validated.criticalStopIndex,
      recommendedMinStartingSoc: computeRecommendedMinStartingSoc(
        safeStartingSoc,
        lowestPointSoc,
        validated.stops[0].arrivalSoc
      ),
      isDirectRoute: false,
      directDistanceMiles: oneWayDistanceMiles,
      directSocUsed: totalTripSocUsed,
      directArrivalSoc,
      tripType,
      hasDestinationCharging,
      stopsPreference,
      plannedStopCount: validated.stops.length,
      stopsPreferenceNote: preferenceNote,
      effectiveRangeMiles,
      consumptionPenaltyPercent,
      rangeAdjustmentExplanation,
      homeChargingActive,
      droppedNearHomeStopForGoal,
      droppedNearDestStopForGoal,
      usingCarRangeEstimate,
      carRangeConsumptionKwhPer100Km,
      carRangeDrivingMode
    };
  }

  // -------------------------------------------------------------
  // Case B: TWO-WAY (ROUND TRIP) PLANNER
  // -------------------------------------------------------------
  const outboundCorridor = filterStationsAlongCorridor(originCoords, destCoords, stations);
  const returnCorridor = filterStationsAlongCorridor(destCoords, originCoords, stations);

  const outboundDirectSocUsed = oneWayDistanceMiles * socPerMile;
  const turnaroundDirectSoc = Math.round(safeStartingSoc - outboundDirectSocUsed);

  let directAfterDestSoc = turnaroundDirectSoc;
  let directDestChargeAdded = 0;
  if (hasDestinationCharging && turnaroundDirectSoc >= MIN_POINT_SOC) {
    directDestChargeAdded = Math.max(0, 90 - turnaroundDirectSoc);
    directAfterDestSoc = Math.max(turnaroundDirectSoc, 90);
  }
  const directReturnArrivalSoc = (hasDestinationCharging && turnaroundDirectSoc >= MIN_POINT_SOC)
    ? Math.round(directAfterDestSoc - outboundDirectSocUsed)
    : Math.round(safeStartingSoc - totalTripDistanceMiles * socPerMile);

  // 1. Direct round-trip gate:
  // 0 stops iff turnaround >= 10% AND final return >= goal AND >= 10%
  const canCompleteRoundTripDirectly =
    turnaroundDirectSoc >= MIN_POINT_SOC &&
    directReturnArrivalSoc >= safeTargetDestSoc &&
    directReturnArrivalSoc >= MIN_POINT_SOC;

  if (stopsPreference === 0 || (stopsPreference === 'auto' && canCompleteRoundTripDirectly)) {
    const lowestPointSoc = Math.min(safeStartingSoc, turnaroundDirectSoc, directReturnArrivalSoc);
    const cannotCompleteSafely = lowestPointSoc < MIN_POINT_SOC;
    return {
      startingSoc: safeStartingSoc,
      targetDestinationSoc: safeTargetDestSoc,
      destinationArrivalSoc: Math.max(0, turnaroundDirectSoc),
      returnArrivalSoc: Math.max(0, directReturnArrivalSoc),
      totalDistanceMiles: totalTripDistanceMiles,
      totalChargeMinutes: 0,
      stops: [],
      outboundStops: [],
      returnStops: [],
      hasLowSocWarning: cannotCompleteSafely || directReturnArrivalSoc < safeTargetDestSoc,
      cannotCompleteSafely,
      lowestPointSoc,
      criticalStopIndex: (turnaroundDirectSoc < 0 || directReturnArrivalSoc < 0) ? 0 : null,
      recommendedMinStartingSoc: computeRecommendedMinStartingSoc(
        safeStartingSoc,
        lowestPointSoc,
        turnaroundDirectSoc
      ),
      isDirectRoute: canCompleteRoundTripDirectly,
      directDistanceMiles: totalTripDistanceMiles,
      directSocUsed: totalTripSocUsed,
      directArrivalSoc: directReturnArrivalSoc,
      tripType,
      turnaroundDestinationSoc: Math.max(0, turnaroundDirectSoc),
      hasDestinationCharging,
      destinationChargeAddedSoc: directDestChargeAdded,
      stopsPreference,
      plannedStopCount: 0,
      stopsPreferenceNote: canCompleteRoundTripDirectly
        ? 'Direct round trip optimal (no charging stops needed)'
        : 'Direct round trip — insufficient charge for safe loop',
      effectiveRangeMiles,
      consumptionPenaltyPercent,
      rangeAdjustmentExplanation,
      homeChargingActive,
      droppedNearHomeStopForGoal: false,
      usingCarRangeEstimate,
      carRangeConsumptionKwhPer100Km,
      carRangeDrivingMode
    };
  }

  // 2. Plan outbound & return stops when direct round trip cannot complete safely/at goal
  let candidateOutboundStations: ChargingStation[] = [];
  let candidateReturnStations: ChargingStation[] = [];
  let outboundGoal = 20;
  let extraOutboundDistAfterTurnaround = 0;
  let capLastOutboundAt80 = false;
  let preferenceNote = '';

  if (typeof stopsPreference === 'number' && stopsPreference > 0) {
    const k = stopsPreference;
    if (k === 1) {
      if (turnaroundDirectSoc < 20 && outboundCorridor.length > 0) {
        candidateOutboundStations = pickEvenlySpacedStations(outboundCorridor, 1);
      } else if (returnCorridor.length > 0) {
        candidateReturnStations = pickEvenlySpacedStations(returnCorridor, 1);
      } else if (outboundCorridor.length > 0) {
        candidateOutboundStations = pickEvenlySpacedStations(outboundCorridor, 1);
      }
    } else {
      const outboundCount = Math.floor(k / 2);
      const returnCount = k - outboundCount;
      candidateOutboundStations = pickEvenlySpacedStations(outboundCorridor, outboundCount);
      candidateReturnStations = pickEvenlySpacedStations(returnCorridor, returnCount);
    }
    preferenceNote = `${candidateOutboundStations.length + candidateReturnStations.length} round-trip stops selected`;
  } else if (hasDestinationCharging) {
    // Destination charging available at turnaround (to 90%):
    // Outbound only needs >= 10% at turnaround (preferring >= 15% if stopping outbound)
    if (turnaroundDirectSoc >= MIN_POINT_SOC) {
      candidateOutboundStations = [];
    } else {
      const outPlan = selectOptimalCorridorStops(
        originCoords,
        destCoords,
        outboundCorridor,
        safeStartingSoc,
        15,
        socPerMile,
        'auto'
      );
      candidateOutboundStations = outPlan.activeStations;
      outboundGoal = 15;
    }

    const simOut = buildValidatedLegStops({
      startPos: originCoords,
      endPos: destCoords,
      candidateStations: candidateOutboundStations,
      startSoc: safeStartingSoc,
      endGoalSoc: outboundGoal,
      socPerMile,
      specs,
      weatherAdjustment,
      legType: 'outbound',
      initialCumulativeDistance: 0,
      initialStopIndex: 0
    });

    const simAfterDest = simOut.endArrivalSoc >= MIN_POINT_SOC
      ? Math.max(simOut.endArrivalSoc, 90)
      : simOut.endArrivalSoc;

    if (simAfterDest - outboundDirectSocUsed >= safeTargetDestSoc && simAfterDest - outboundDirectSocUsed >= MIN_POINT_SOC) {
      candidateReturnStations = [];
    } else {
      const retPlan = selectOptimalCorridorStops(
        destCoords,
        originCoords,
        returnCorridor,
        simAfterDest,
        safeTargetDestSoc,
        socPerMile,
        'auto'
      );
      candidateReturnStations = retPlan.activeStations;
    }
  } else {
    // NO destination charging:
    if (turnaroundDirectSoc < 20) {
      // Rule 2: Prefer stopping BEFORE arriving at turnaround if arrival there would be < 20%
      // Also consider chargers near turnaround (within ~15 km) which are already in outboundCorridor.
      const outPlan = selectOptimalCorridorStops(
        originCoords,
        destCoords,
        outboundCorridor,
        safeStartingSoc,
        20,
        socPerMile,
        'auto'
      );
      candidateOutboundStations = outPlan.activeStations;

      if (candidateOutboundStations.length > 0) {
        const lastOut = candidateOutboundStations[candidateOutboundStations.length - 1];
        const distLastOutToDest = Math.max(1, getDistanceMiles(lastOut.position, destCoords));
        const neededForWholeReturn = Math.ceil((distLastOutToDest + oneWayDistanceMiles) * socPerMile + safeTargetDestSoc + 5);

        if (neededForWholeReturn <= FAST_CHARGE_CAP_SOC) {
          // Single outbound stop (<= 80%) covers turnaround AND full return home!
          outboundGoal = safeTargetDestSoc;
          extraOutboundDistAfterTurnaround = oneWayDistanceMiles;
          capLastOutboundAt80 = true;
          candidateReturnStations = [];
        } else {
          // Charge up to 80% on outbound (if return stop can finish cleanly <= 80%), or >80% if no return stop exists
          const simOutAt80 = buildValidatedLegStops({
            startPos: originCoords,
            endPos: destCoords,
            candidateStations: candidateOutboundStations,
            startSoc: safeStartingSoc,
            endGoalSoc: safeTargetDestSoc,
            extraRemainingDistAfterEnd: oneWayDistanceMiles,
            capFinalStopAt80: true,
            socPerMile,
            specs,
            weatherAdjustment,
            legType: 'outbound',
            initialCumulativeDistance: 0,
            initialStopIndex: 0
          });

          const retPlanFrom80 = selectOptimalCorridorStops(
            destCoords,
            originCoords,
            returnCorridor,
            simOutAt80.endArrivalSoc,
            safeTargetDestSoc,
            socPerMile,
            'auto'
          );

          if (retPlanFrom80.activeStations.length > 0) {
            outboundGoal = safeTargetDestSoc;
            extraOutboundDistAfterTurnaround = oneWayDistanceMiles;
            capLastOutboundAt80 = true;
            candidateReturnStations = retPlanFrom80.activeStations;
          } else if (neededForWholeReturn <= MAX_CHARGE_CAP_SOC) {
            // No return stop available/needed if we charge past 80% at the outbound stop
            outboundGoal = safeTargetDestSoc;
            extraOutboundDistAfterTurnaround = oneWayDistanceMiles;
            capLastOutboundAt80 = false;
            candidateReturnStations = [];
          } else {
            // Very long trip: arrive at turnaround with enough to reach first return charger or >= 20%
            let minTurnaroundNeeded = 20;
            if (returnCorridor.length > 0) {
              const firstRetDist = getDistanceMiles(destCoords, returnCorridor[0].position);
              minTurnaroundNeeded = Math.min(45, Math.max(20, Math.ceil(firstRetDist * socPerMile + MIN_POINT_SOC)));
            }
            outboundGoal = minTurnaroundNeeded;
            capLastOutboundAt80 = true;

            const simOutLong = buildValidatedLegStops({
              startPos: originCoords,
              endPos: destCoords,
              candidateStations: candidateOutboundStations,
              startSoc: safeStartingSoc,
              endGoalSoc: outboundGoal,
              capFinalStopAt80: true,
              socPerMile,
              specs,
              weatherAdjustment,
              legType: 'outbound',
              initialCumulativeDistance: 0,
              initialStopIndex: 0
            });

            const retPlanLong = selectOptimalCorridorStops(
              destCoords,
              originCoords,
              returnCorridor,
              simOutLong.endArrivalSoc,
              safeTargetDestSoc,
              socPerMile,
              'auto'
            );
            candidateReturnStations = retPlanLong.activeStations;
          }
        }
      } else if (turnaroundDirectSoc >= MIN_POINT_SOC) {
        // No outbound station matched, but turnaround is still >= 10% -> try return corridor
        const retPlan = selectOptimalCorridorStops(
          destCoords,
          originCoords,
          returnCorridor,
          turnaroundDirectSoc,
          safeTargetDestSoc,
          socPerMile,
          'auto'
        );
        candidateReturnStations = retPlan.activeStations;
      }
    } else {
      // Turnaround direct arrival is >= 20%: outbound needs 0 stops; plan return stops
      candidateOutboundStations = [];
      const retPlan = selectOptimalCorridorStops(
        destCoords,
        originCoords,
        returnCorridor,
        turnaroundDirectSoc,
        safeTargetDestSoc,
        socPerMile,
        'auto'
      );
      candidateReturnStations = retPlan.activeStations;

      // Fallback if no return station is usable: try 1 outbound stop
      if (candidateReturnStations.length === 0 && outboundCorridor.length > 0) {
        const bestOut = pickMinimalDetourTopUpStation(
          originCoords,
          destCoords,
          outboundCorridor,
          safeStartingSoc,
          Math.min(95, Math.ceil(oneWayDistanceMiles * socPerMile + safeTargetDestSoc)),
          socPerMile,
          true
        );
        if (bestOut) {
          candidateOutboundStations = [bestOut];
          outboundGoal = safeTargetDestSoc;
          extraOutboundDistAfterTurnaround = oneWayDistanceMiles;
          capLastOutboundAt80 = true;
        }
      }
    }
  }

  // Build validated Outbound telemetry
  const outboundTelemetry = buildValidatedLegStops({
    startPos: originCoords,
    endPos: destCoords,
    candidateStations: candidateOutboundStations,
    startSoc: safeStartingSoc,
    endGoalSoc: outboundGoal,
    extraRemainingDistAfterEnd: extraOutboundDistAfterTurnaround,
    capFinalStopAt80: capLastOutboundAt80,
    socPerMile,
    specs,
    weatherAdjustment,
    legType: 'outbound',
    initialCumulativeDistance: 0,
    initialStopIndex: 0
  });

  const turnaroundArrivalSoc = outboundTelemetry.endArrivalSoc;
  let afterDestSoc = turnaroundArrivalSoc;
  let destinationChargeAddedSoc = 0;
  if (hasDestinationCharging && turnaroundArrivalSoc >= MIN_POINT_SOC) {
    const targetTurnaroundSoc = 90;
    if (afterDestSoc < targetTurnaroundSoc) {
      destinationChargeAddedSoc = targetTurnaroundSoc - afterDestSoc;
      afterDestSoc = targetTurnaroundSoc;
    }
  }

  // Build validated Return telemetry
  let returnTelemetry = buildValidatedLegStops({
    startPos: destCoords,
    endPos: originCoords,
    candidateStations: candidateReturnStations,
    startSoc: afterDestSoc,
    endGoalSoc: safeTargetDestSoc,
    socPerMile,
    specs,
    weatherAdjustment,
    legType: 'return',
    initialCumulativeDistance: outboundTelemetry.endCumulativeDistance,
    initialStopIndex: outboundTelemetry.nextStopIndex
  });

  let droppedNearHomeStopForGoal = false;
  if (homeChargingActive && stopsPreference === 'auto' && returnTelemetry.stops.length > 0) {
    const lastReturn = returnTelemetry.stops[returnTelemetry.stops.length - 1];
    if (isWithin20KmOfPoint(lastReturn.station.position, originCoords)) {
      const simReturnWithoutLast = buildValidatedLegStops({
        startPos: destCoords,
        endPos: originCoords,
        candidateStations: returnTelemetry.stops.slice(0, -1).map(s => s.station),
        startSoc: afterDestSoc,
        endGoalSoc: safeTargetDestSoc,
        socPerMile,
        specs,
        weatherAdjustment,
        legType: 'return',
        initialCumulativeDistance: outboundTelemetry.endCumulativeDistance,
        initialStopIndex: outboundTelemetry.nextStopIndex
      });
      if (simReturnWithoutLast.lowestSocInLeg >= MIN_POINT_SOC && simReturnWithoutLast.endArrivalSoc >= MIN_POINT_SOC) {
        returnTelemetry = simReturnWithoutLast;
        droppedNearHomeStopForGoal = true;
      }
    }
  }

  const allStops: CalculatedStationStop[] = [
    ...outboundTelemetry.stops,
    ...returnTelemetry.stops
  ];
  allStops.forEach((s, idx) => {
    s.stopIndex = idx;
  });

  const totalChargeMinutes = allStops.reduce((sum, s) => sum + s.estimatedChargeMinutes, 0);
  const totalDistanceMiles = outboundTelemetry.legTotalDistanceMiles + returnTelemetry.legTotalDistanceMiles;
  const returnFinalArrivalSoc = returnTelemetry.endArrivalSoc;

  const lowestPointSoc = Math.min(
    safeStartingSoc,
    outboundTelemetry.lowestSocInLeg,
    returnTelemetry.lowestSocInLeg
  );
  const cannotCompleteSafely = lowestPointSoc < MIN_POINT_SOC;
  const isDirectRoute =
    allStops.length === 0 &&
    !cannotCompleteSafely &&
    (droppedNearHomeStopForGoal || returnFinalArrivalSoc >= safeTargetDestSoc);

  const firstReachArrival = allStops.length > 0 ? allStops[0].arrivalSoc : turnaroundArrivalSoc;

  return {
    startingSoc: safeStartingSoc,
    targetDestinationSoc: safeTargetDestSoc,
    destinationArrivalSoc: turnaroundArrivalSoc,
    returnArrivalSoc: returnFinalArrivalSoc,
    totalDistanceMiles: allStops.length === 0 ? totalTripDistanceMiles : totalDistanceMiles,
    totalChargeMinutes,
    stops: allStops,
    outboundStops: outboundTelemetry.stops,
    returnStops: returnTelemetry.stops,
    hasLowSocWarning: cannotCompleteSafely || (!droppedNearHomeStopForGoal && returnFinalArrivalSoc < safeTargetDestSoc),
    cannotCompleteSafely,
    lowestPointSoc,
    criticalStopIndex: outboundTelemetry.criticalStopIndex ?? returnTelemetry.criticalStopIndex,
    recommendedMinStartingSoc: computeRecommendedMinStartingSoc(
      safeStartingSoc,
      lowestPointSoc,
      firstReachArrival
    ),
    isDirectRoute,
    directDistanceMiles: totalTripDistanceMiles,
    directSocUsed: totalTripSocUsed,
    directArrivalSoc: directReturnArrivalSoc,
    tripType,
    turnaroundDestinationSoc: turnaroundArrivalSoc,
    hasDestinationCharging,
    destinationChargeAddedSoc,
    stopsPreference,
    plannedStopCount: allStops.length,
    stopsPreferenceNote: preferenceNote || `Auto: ${allStops.length} optimal round-trip stop${allStops.length !== 1 ? 's' : ''}`,
    effectiveRangeMiles,
    consumptionPenaltyPercent,
    rangeAdjustmentExplanation,
    homeChargingActive,
    droppedNearHomeStopForGoal,
    usingCarRangeEstimate,
    carRangeConsumptionKwhPer100Km,
    carRangeDrivingMode
  };
}

/**
 * Builds the charging plan.
 *
 * Pass `route` (a real driving route) whenever you have one: distances, stop
 * order and gap detection are then measured along the road. Without it the
 * engine falls back to straight-line estimates, which should only be used
 * for previews, never shown as a plan.
 */
export function calculateRouteChargeTelemetry(
  startingSoc: number,
  originCoords: LatLng | null,
  destCoords: LatLng | null,
  stations: ChargingStation[],
  specs: VehicleSpecs,
  targetDestinationSoc: number = 20,
  tripType: TripType = 'one-way',
  hasDestinationCharging: boolean = false,
  stopsPreference: StopsPreference = 'auto',
  weatherAdjustment?: WeatherAdjustmentConfig,
  homeChargingActive: boolean = false,
  carRangeEstimate?: CarRangeEstimateInput | null,
  route?: RouteGeometryInput | null
): RouteChargeSummary {
  const runCore = () =>
    calculateRouteChargeTelemetryCore(
      startingSoc,
      originCoords,
      destCoords,
      stations,
      specs,
      targetDestinationSoc,
      tripType,
      hasDestinationCharging,
      stopsPreference,
      weatherAdjustment,
      homeChargingActive,
      carRangeEstimate
    );

  if (!route || !Array.isArray(route.coordinates) || route.coordinates.length < 2 || !originCoords || !destCoords) {
    return runCore();
  }

  const previous = activeRoute;
  activeRoute = {
    index: buildRouteIndex(route.coordinates, route.distanceMiles),
    cache: new Map()
  };
  try {
    const summary = runCore();

    // Gap detection: is any stretch between compatible chargers longer than the car can drive?
    const range = Math.max(50, summary.effectiveRangeMiles);
    const outbound = filterStationsAlongActiveRoute(originCoords, destCoords, stations);
    const checkpoints = outbound.map(s => ({
      alongMiles: projectOnActiveRoute(s.position)!.alongMiles,
      label: s.city || s.name.replace(/^Tesla Supercharger\s*-\s*/i, '')
    }));
    const destProjection = projectOnActiveRoute(destCoords)!;
    const chargerGaps = findChargingGaps(
      destProjection.alongMiles,
      checkpoints,
      {
        firstLegMiles: ((summary.startingSoc - MIN_POINT_SOC) / 100) * range,
        middleLegMiles: ((MAX_CHARGE_CAP_SOC - MIN_POINT_SOC) / 100) * range,
        lastLegMiles: ((MAX_CHARGE_CAP_SOC - MIN_POINT_SOC) / 100) * range
      },
      'Start',
      'Destination'
    );

    return {
      ...summary,
      usesRoadRoute: true,
      routeDurationMinutes:
        typeof route.durationMinutes === 'number' ? Math.round(route.durationMinutes) : undefined,
      chargerGaps
    };
  } finally {
    activeRoute = previous;
  }
}
