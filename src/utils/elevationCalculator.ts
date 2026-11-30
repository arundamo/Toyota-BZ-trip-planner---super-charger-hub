import { LatLng, VehicleSpecs, WeatherAdjustmentConfig, CarRangeEstimateInput } from '../types';
import { CalculatedStationStop, TripType } from './routeCalculator';
import { getEffectiveConsumptionAndRange } from '../data/toyotaModels';

export interface ElevationPoint {
  distanceMiles: number;
  distanceKm: number;
  elevationMeters: number;
  elevationFeet: number;
  gradePercent: number;
  elevationChangeMeters: number;
  predictedWhPerMile: number;
  predictedKwhPer100Km: number;
  baselineWhPerMile: number;
  baselineKwhPer100Km: number;
  consumptionDeltaPercent: number;
  terrainImpactType: 'heavy_climb' | 'moderate_climb' | 'flat' | 'regen_descent' | 'heavy_regen';
  cumulativeEnergyKwh: number;
  batterySoc: number;
  stationStop?: CalculatedStationStop;
  isStationStop?: boolean;
  legType: 'outbound' | 'return';
}

export interface TerrainSummary {
  minElevationMeters: number;
  maxElevationMeters: number;
  minElevationFeet: number;
  maxElevationFeet: number;
  totalAscentMeters: number;
  totalDescentMeters: number;
  totalAscentFeet: number;
  totalDescentFeet: number;
  netElevationChangeMeters: number;
  netElevationChangeFeet: number;
  maxUphillGrade: number;
  maxDownhillGrade: number;
  avgConsumptionWhPerMile: number;
  avgConsumptionKwhPer100Km: number;
  baselineConsumptionWhPerMile: number;
  baselineConsumptionKwhPer100Km: number;
  terrainEnergyDeltaKwh: number;
  terrainRangeDeltaMiles: number;
  terrainRangeDeltaKm: number;
  points: ElevationPoint[];
  outboundPoints: ElevationPoint[];
  returnPoints: ElevationPoint[];
  hasSubstantialTerrain: boolean;
}

export interface SampledRoutePoint {
  lat: number;
  lng: number;
  distanceMiles: number;
  legType: 'outbound' | 'return';
  stationStop?: CalculatedStationStop;
}

const KM_PER_MILE = 1.609344;

function rawHaversineKm(a: LatLng, b: LatLng): number {
  if (a.lat === b.lat && a.lng === b.lng) return 0;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function sampleDirectedLegPoints(params: {
  nodes: Array<{ pos: LatLng; station?: CalculatedStationStop }>;
  legStartMiles: number;
  legTotalMiles: number;
  legType: 'outbound' | 'return';
  stepKm: number;
}): SampledRoutePoint[] {
  const { nodes, legStartMiles, legTotalMiles, legType, stepKm } = params;
  if (nodes.length < 2) return [];

  const segRawKms: number[] = [];
  let totalRawKm = 0;
  for (let i = 0; i < nodes.length - 1; i++) {
    const segKm = Math.max(0.05, rawHaversineKm(nodes[i].pos, nodes[i + 1].pos));
    segRawKms.push(segKm);
    totalRawKm += segKm;
  }

  const samples: SampledRoutePoint[] = [];
  let cumulRawKm = 0;

  for (let i = 0; i < nodes.length - 1; i++) {
    const startNode = nodes[i];
    const endNode = nodes[i + 1];
    const segKm = segRawKms[i];
    const numSteps = Math.max(1, Math.round(segKm / stepKm));

    for (let s = 0; s < numSteps; s++) {
      const frac = s / numSteps;
      const lat = Number((startNode.pos.lat + frac * (endNode.pos.lat - startNode.pos.lat)).toFixed(5));
      const lng = Number((startNode.pos.lng + frac * (endNode.pos.lng - startNode.pos.lng)).toFixed(5));
      const distFrac = totalRawKm > 0 ? (cumulRawKm + frac * segKm) / totalRawKm : 0;
      const distanceMiles =
        s === 0 && startNode.station
          ? startNode.station.distanceFromOriginMiles
          : legStartMiles + distFrac * legTotalMiles;

      samples.push({
        lat,
        lng,
        distanceMiles,
        legType,
        stationStop: s === 0 ? startNode.station : undefined
      });
    }
    cumulRawKm += segKm;
  }

  const lastNode = nodes[nodes.length - 1];
  samples.push({
    lat: Number(lastNode.pos.lat.toFixed(5)),
    lng: Number(lastNode.pos.lng.toFixed(5)),
    distanceMiles: legStartMiles + legTotalMiles,
    legType,
    stationStop: lastNode.station
  });

  return samples;
}

/**
 * Samples points roughly every ~2 km along the actual route polyline (outbound + optional return).
 */
export function sampleRouteElevationPoints(
  originCoords: LatLng | null,
  destCoords: LatLng | null,
  totalDistanceMiles: number,
  calculatedStops: CalculatedStationStop[],
  tripType: TripType = 'one-way'
): SampledRoutePoint[] {
  if (!originCoords || !destCoords || totalDistanceMiles <= 0) {
    return [];
  }

  const isRoundTrip = tripType === 'two-way';
  const oneWayMiles = isRoundTrip ? totalDistanceMiles / 2 : totalDistanceMiles;
  const totalKm = totalDistanceMiles * KM_PER_MILE;
  // ~2 km spacing on normal trips; gracefully widen only on multi-thousand-km continental trips to bound API batches
  const stepKm = totalKm > 800 ? Math.max(2, totalKm / 400) : 2;

  const outboundStops = calculatedStops.filter(s => s.legType !== 'return');
  const outboundNodes: Array<{ pos: LatLng; station?: CalculatedStationStop }> = [
    { pos: originCoords },
    ...outboundStops.map(s => ({ pos: s.station.position, station: s })),
    { pos: destCoords }
  ];

  const outboundSamples = sampleDirectedLegPoints({
    nodes: outboundNodes,
    legStartMiles: 0,
    legTotalMiles: oneWayMiles,
    legType: 'outbound',
    stepKm
  });

  if (!isRoundTrip) {
    return outboundSamples;
  }

  const returnStops = calculatedStops.filter(s => s.legType === 'return');
  const returnNodes: Array<{ pos: LatLng; station?: CalculatedStationStop }> = [
    { pos: destCoords },
    ...returnStops.map(s => ({ pos: s.station.position, station: s })),
    { pos: originCoords }
  ];

  const returnSamples = sampleDirectedLegPoints({
    nodes: returnNodes,
    legStartMiles: oneWayMiles,
    legTotalMiles: oneWayMiles,
    legType: 'return',
    stepKm
  });

  return [...outboundSamples, ...returnSamples];
}

/**
 * Computes terrain summary, ascent/descent, grade, consumption, and SoC from real API elevations.
 */
export function buildTerrainSummaryFromElevations(
  sampledPoints: SampledRoutePoint[],
  elevationsMeters: number[],
  specs: VehicleSpecs,
  startingSoc: number = 80,
  tripType: TripType = 'one-way',
  weatherAdjustment?: WeatherAdjustmentConfig,
  carRangeEstimate?: CarRangeEstimateInput | null
): TerrainSummary | null {
  if (
    sampledPoints.length < 2 ||
    elevationsMeters.length !== sampledPoints.length ||
    elevationsMeters.some(v => typeof v !== 'number' || !Number.isFinite(v))
  ) {
    return null;
  }

  const { baseWhPerMile } = getEffectiveConsumptionAndRange(
    specs,
    startingSoc,
    weatherAdjustment,
    carRangeEstimate
  );
  const baseKwhPer100Km = baseWhPerMile * 0.0621371;

  let vehicleMassKg = specs.drivetrain === 'AWD' ? 2080 : 2000;
  if (specs.cargoLoad === 'heavy') vehicleMassKg += 180;
  if (specs.cargoLoad === 'roof_box') vehicleMassKg += 90;

  const g = 9.81;
  const driveEfficiency = 0.88;
  const regenEfficiency = 0.72;
  const isRoundTrip = tripType === 'two-way';

  const processedPoints: ElevationPoint[] = [];
  let totalAscentM = 0;
  let totalDescentM = 0;
  let cumulativeEnergyKwh = 0;
  let currentSoc = startingSoc;
  let maxUphillGrade = 0;
  let maxDownhillGrade = 0;

  for (let i = 0; i < sampledPoints.length; i++) {
    const curr = sampledPoints[i];
    const currElev = elevationsMeters[i];
    const prev = i > 0 ? sampledPoints[i - 1] : curr;
    const prevElev = i > 0 ? elevationsMeters[i - 1] : currElev;

    const legDistMiles = i === 0 ? 0 : Math.max(0.05, curr.distanceMiles - prev.distanceMiles);
    const legDistMeters = legDistMiles * 1609.344;
    const deltaElevM = i === 0 ? 0 : currElev - prevElev;

    if (deltaElevM > 0) totalAscentM += deltaElevM;
    if (deltaElevM < 0) totalDescentM += Math.abs(deltaElevM);

    const gradePercent =
      i > 0 && legDistMeters > 0
        ? Number(((deltaElevM / legDistMeters) * 100).toFixed(1))
        : 0;
    if (gradePercent > maxUphillGrade) maxUphillGrade = gradePercent;
    if (gradePercent < maxDownhillGrade) maxDownhillGrade = gradePercent;

    const deltaJoules = vehicleMassKg * g * deltaElevM;
    const deltaKwhPhysics = deltaJoules / 3600000;

    let terrainWhSegment = 0;
    if (deltaElevM > 0) {
      terrainWhSegment = (deltaKwhPhysics * 1000) / driveEfficiency;
    } else if (deltaElevM < 0) {
      terrainWhSegment = (deltaKwhPhysics * 1000) * regenEfficiency;
    }

    const baseWhSegment = baseWhPerMile * legDistMiles;
    const totalWhSegment = i === 0 ? 0 : Math.max(-100, baseWhSegment + terrainWhSegment);
    const predictedWhPerMile =
      i === 0 || legDistMiles <= 0 ? baseWhPerMile : Math.round(totalWhSegment / legDistMiles);
    const predictedKwhPer100Km = Number((predictedWhPerMile * 0.0621371).toFixed(1));

    cumulativeEnergyKwh += totalWhSegment / 1000;

    const usableKwh = specs.usableCapacityKwh || specs.batteryCapacityKwh || 71.4;
    const socDelta = (totalWhSegment / 1000 / usableKwh) * 100;
    currentSoc = Math.max(0, Math.min(100, currentSoc - socDelta));

    if (curr.stationStop) {
      currentSoc = curr.stationStop.targetDepartureSoc;
    }

    const consumptionDeltaPercent = Math.round(((predictedWhPerMile - baseWhPerMile) / baseWhPerMile) * 100);
    let terrainImpactType: ElevationPoint['terrainImpactType'] = 'flat';
    if (consumptionDeltaPercent >= 35) {
      terrainImpactType = 'heavy_climb';
    } else if (consumptionDeltaPercent > 10) {
      terrainImpactType = 'moderate_climb';
    } else if (consumptionDeltaPercent <= -40) {
      terrainImpactType = 'heavy_regen';
    } else if (consumptionDeltaPercent < -10) {
      terrainImpactType = 'regen_descent';
    }

    processedPoints.push({
      distanceMiles: Number(curr.distanceMiles.toFixed(1)),
      distanceKm: Number((curr.distanceMiles * KM_PER_MILE).toFixed(1)),
      elevationMeters: Math.round(currElev),
      elevationFeet: Math.round(currElev * 3.28084),
      gradePercent,
      elevationChangeMeters: Math.round(deltaElevM),
      predictedWhPerMile,
      predictedKwhPer100Km,
      baselineWhPerMile: baseWhPerMile,
      baselineKwhPer100Km: Number(baseKwhPer100Km.toFixed(1)),
      consumptionDeltaPercent,
      terrainImpactType,
      cumulativeEnergyKwh: Number(cumulativeEnergyKwh.toFixed(2)),
      batterySoc: Math.round(currentSoc),
      stationStop: curr.stationStop,
      isStationStop: Boolean(curr.stationStop),
      legType: curr.legType
    });
  }

  const elevationsM = processedPoints.map(p => p.elevationMeters);
  const minElevationMeters = Math.min(...elevationsM);
  const maxElevationMeters = Math.max(...elevationsM);
  const originElev = elevationsMeters[0];
  const destElev = elevationsMeters[elevationsMeters.length - 1];

  const totalAscentFeet = Math.round(totalAscentM * 3.28084);
  const totalDescentFeet = Math.round(totalDescentM * 3.28084);
  const netElevationChangeMeters = isRoundTrip ? 0 : Math.round(destElev - originElev);
  const netElevationChangeFeet = Math.round(netElevationChangeMeters * 3.28084);

  const totalPredictedWh = processedPoints.reduce((acc, p, idx) => {
    if (idx === 0) return 0;
    const segDist = Math.max(0, p.distanceMiles - processedPoints[idx - 1].distanceMiles);
    return acc + p.predictedWhPerMile * segDist;
  }, 0);
  const totalDistance = processedPoints[processedPoints.length - 1]?.distanceMiles || 1;
  const avgConsumptionWhPerMile = Math.round(totalPredictedWh / totalDistance);
  const avgConsumptionKwhPer100Km = Number((avgConsumptionWhPerMile * 0.0621371).toFixed(1));

  const baselineTotalWh = baseWhPerMile * totalDistance;
  const terrainEnergyDeltaKwh = Number(((totalPredictedWh - baselineTotalWh) / 1000).toFixed(2));
  const terrainRangeDeltaMiles = Number((-terrainEnergyDeltaKwh / (baseWhPerMile / 1000)).toFixed(1));
  const terrainRangeDeltaKm = Number((terrainRangeDeltaMiles * KM_PER_MILE).toFixed(1));

  const outboundPoints = processedPoints.filter(p => p.legType === 'outbound');
  const returnPoints = processedPoints.filter(p => p.legType === 'return');
  const hasSubstantialTerrain = totalAscentM > 35 || Math.abs(maxElevationMeters - minElevationMeters) > 30;

  return {
    minElevationMeters,
    maxElevationMeters,
    minElevationFeet: Math.round(minElevationMeters * 3.28084),
    maxElevationFeet: Math.round(maxElevationMeters * 3.28084),
    totalAscentMeters: Math.round(totalAscentM),
    totalDescentMeters: Math.round(totalDescentM),
    totalAscentFeet,
    totalDescentFeet,
    netElevationChangeMeters,
    netElevationChangeFeet,
    maxUphillGrade,
    maxDownhillGrade,
    avgConsumptionWhPerMile,
    avgConsumptionKwhPer100Km,
    baselineConsumptionWhPerMile: baseWhPerMile,
    baselineConsumptionKwhPer100Km: Number(baseKwhPer100Km.toFixed(1)),
    terrainEnergyDeltaKwh,
    terrainRangeDeltaMiles,
    terrainRangeDeltaKm,
    points: processedPoints,
    outboundPoints,
    returnPoints,
    hasSubstantialTerrain
  };
}
