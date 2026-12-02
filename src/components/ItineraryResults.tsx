import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ShieldAlert
} from 'lucide-react';
import { ChargingStation, DistanceUnit, LatLng, VehicleSpecs, WeatherAdjustmentConfig, CarRangeEstimateInput } from '../types';
import { RouteChargeSummary, TripType, getDistanceMiles } from '../utils/routeCalculator';
import { formatDistance, KM_PER_MILE } from '../utils/unitConverter';
import { formatShortPlaceName } from '../utils/placeName';
import { detectCanadaUsBorderCrossings, detectNorthAmericaCountry } from '../utils/borderUtils';
import { getWeatherAdjustmentDetails } from '../data/toyotaModels';
import RouteMap from './RouteMap';
import { ElevationProfile } from './ElevationProfile';

interface ItineraryResultsProps {
  origin: string;
  destination: string;
  originCoords: LatLng | null;
  destCoords: LatLng | null;
  tripType: TripType;
  routeSummary: RouteChargeSummary;
  loading: boolean;
  startingSoc: number;
  distanceUnit: DistanceUnit;
  targetDestinationSoc: number;
  filteredStations: ChargingStation[];
  allStations: ChargingStation[];
  selectedStationId: string | null;
  onSelectStation: (id: string | null) => void;
  showOptionalStations?: boolean;
  onResetFilters: () => void;
  specs: VehicleSpecs;
  weatherAdjustment: WeatherAdjustmentConfig;
  carRangeEstimate?: CarRangeEstimateInput | null;
  explanation: string;
  theme: 'light' | 'dark';
  /** Real driving route geometry to draw on the map. */
  routePath?: LatLng[] | null;
}

function formatDuration(totalMinutes: number): string {
  if (totalMinutes <= 0) return '0 min';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

function rawHaversineKm(a: LatLng, b: LatLng): number {
  if (a.lat === b.lat && a.lng === b.lng) return 0;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sinDLng *
      sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function pointToSegmentKm(p: LatLng, a: LatLng, b: LatLng): { perpKm: number; detourKm: number } {
  const latMid = (((a.lat + b.lat) / 2) * Math.PI) / 180;
  const kx = Math.cos(latMid);
  const dx = (b.lng - a.lng) * kx;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    const d = rawHaversineKm(p, a);
    return { perpKm: d, detourKm: d * 1.25 };
  }

  const px = (p.lng - a.lng) * kx;
  const py = p.lat - a.lat;
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / lenSq));
  const closest: LatLng = {
    lat: a.lat + t * (b.lat - a.lat),
    lng: a.lng + t * (b.lng - a.lng)
  };

  const perpKm = rawHaversineKm(p, closest);
  const detourKm = Math.max(
    0,
    (rawHaversineKm(a, p) + rawHaversineKm(p, b) - rawHaversineKm(a, b)) * 1.25
  );
  return { perpKm, detourKm };
}

const NON_TERMINAL_ABBREVS = /(?:^|[\s(])(?:St|Mt|Dr|Mr|Mrs|Ms|Jr|Sr|Ave|Rd|Blvd|Hwy|Rte|approx|vs|e\.g|i\.e|U\.S)\.$/i;

/**
 * Splits text into sentences without breaking decimal numbers ("74.7 kWh") or abbreviations ("St. Catharines").
 */
export function splitSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '.' || ch === '!' || ch === '?') {
      const prevChar = i > 0 ? cleaned[i - 1] : '';
      const nextChar = i + 1 < cleaned.length ? cleaned[i + 1] : '';
      if (ch === '.' && /\d/.test(prevChar) && /\d/.test(nextChar)) {
        continue;
      }
      if (ch === '.' && NON_TERMINAL_ABBREVS.test(cleaned.slice(start, i + 1))) {
        continue;
      }
      if (i + 1 === cleaned.length || /\s/.test(nextChar)) {
        const part = cleaned.slice(start, i + 1).trim();
        if (part) sentences.push(part);
        start = i + 1;
      }
    }
  }

  const tail = cleaned.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

export default function ItineraryResults({
  origin,
  destination,
  originCoords,
  destCoords,
  tripType,
  routeSummary,
  loading,
  startingSoc,
  distanceUnit,
  targetDestinationSoc,
  filteredStations,
  allStations,
  selectedStationId,
  onSelectStation,
  showOptionalStations = false,
  onResetFilters,
  specs,
  weatherAdjustment,
  carRangeEstimate,
  explanation,
  theme,
  routePath = null
}: ItineraryResultsProps) {
  const [backupOpen, setBackupOpen] = useState(false);
  const [elevationOpen, setElevationOpen] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [showAllTips, setShowAllTips] = useState(false);

  const plannedStopIds = useMemo(() => {
    return new Set(routeSummary.stops.map(s => s.station.id));
  }, [routeSummary.stops]);

  const backupEntries = useMemo(() => {
    const candidates = filteredStations.filter(s => !plannedStopIds.has(s.id));
    if (!originCoords || !destCoords) {
      return candidates.map(station => ({
        station,
        distFromStartMiles: 0,
        detourMiles: 0,
        proj: 0
      }));
    }

    const segments: Array<[LatLng, LatLng]> = [];
    const outboundPts: LatLng[] = [
      originCoords,
      ...routeSummary.outboundStops.map(s => s.station.position),
      destCoords
    ];
    for (let i = 0; i < outboundPts.length - 1; i++) {
      segments.push([outboundPts[i], outboundPts[i + 1]]);
    }
    if (tripType === 'two-way') {
      const returnPts: LatLng[] = [
        destCoords,
        ...routeSummary.returnStops.map(s => s.station.position),
        originCoords
      ];
      for (let i = 0; i < returnPts.length - 1; i++) {
        segments.push([returnPts[i], returnPts[i + 1]]);
      }
    }

    const latMid = (((originCoords.lat + destCoords.lat) / 2) * Math.PI) / 180;
    const kx = Math.cos(latMid);
    const dx = (destCoords.lng - originCoords.lng) * kx;
    const dy = destCoords.lat - originCoords.lat;
    const lenSq = dx * dx + dy * dy;

    const results: Array<{
      station: ChargingStation;
      distFromStartMiles: number;
      detourMiles: number;
      proj: number;
    }> = [];

    for (const station of candidates) {
      let bestPerpKm = Infinity;
      let bestDetourKm = Infinity;
      for (const [segA, segB] of segments) {
        const { perpKm, detourKm } = pointToSegmentKm(station.position, segA, segB);
        if (perpKm < bestPerpKm) {
          bestPerpKm = perpKm;
          bestDetourKm = detourKm;
        }
      }

      if (bestPerpKm <= 10) {
        const distFromStartMiles = getDistanceMiles(originCoords, station.position);
        const detourMiles = bestDetourKm / KM_PER_MILE;
        const proj =
          lenSq > 0
            ? ((station.position.lng - originCoords.lng) * kx * dx +
                (station.position.lat - originCoords.lat) * dy) /
              lenSq
            : distFromStartMiles;

        results.push({
          station,
          distFromStartMiles,
          detourMiles,
          proj
        });
      }
    }

    results.sort((a, b) => a.proj - b.proj);
    return results;
  }, [
    filteredStations,
    plannedStopIds,
    originCoords,
    destCoords,
    routeSummary.outboundStops,
    routeSummary.returnStops,
    tripType
  ]);

  const mapCorridorStations = useMemo(() => {
    return [
      ...routeSummary.stops.map(s => s.station),
      ...backupEntries.map(b => b.station)
    ];
  }, [routeSummary.stops, backupEntries]);

  const effectiveArrivalSoc =
    tripType === 'two-way'
      ? (routeSummary.returnArrivalSoc ?? routeSummary.destinationArrivalSoc)
      : routeSummary.destinationArrivalSoc;

  const sumStopChargeMinutes = useMemo(() => {
    return routeSummary.stops.reduce((sum, s) => sum + s.estimatedChargeMinutes, 0);
  }, [routeSummary.stops]);

  const borderInfo = useMemo(() => {
    return detectCanadaUsBorderCrossings(origin, destination, originCoords, destCoords, tripType);
  }, [origin, destination, originCoords, destCoords, tripType]);

  // Prefer the routing provider's real drive time; fall back to an average-speed estimate.
  const estimatedDriveMinutes = Math.max(
    5,
    typeof routeSummary.routeDurationMinutes === 'number'
      ? Math.round(routeSummary.routeDurationMinutes * (tripType === 'two-way' ? 2 : 1))
      : Math.round((routeSummary.totalDistanceMiles / 62) * 60)
  );
  const totalTripMinutes = estimatedDriveMinutes + sumStopChargeMinutes + borderInfo.totalBorderMinutes;

  const shortOrigin = useMemo(() => formatShortPlaceName(origin), [origin]);
  const shortDestination = useMemo(() => formatShortPlaceName(destination), [destination]);

  const isColdWeatherActive = useMemo(() => {
    return getWeatherAdjustmentDetails(weatherAdjustment, specs.weatherCondition).isActive;
  }, [weatherAdjustment, specs.weatherCondition]);

  const droppedNearEndStop = Boolean(
    routeSummary.droppedNearHomeStopForGoal || routeSummary.droppedNearDestStopForGoal
  );
  const belowGoal =
    effectiveArrivalSoc < targetDestinationSoc && !droppedNearEndStop;
  const showWarning = !loading && (routeSummary.cannotCompleteSafely || belowGoal || routeSummary.hasLowSocWarning);
  const showChargeAtHomeNote =
    !loading &&
    Boolean(routeSummary.homeChargingActive) &&
    !routeSummary.cannotCompleteSafely &&
    effectiveArrivalSoc >= 10 &&
    (Boolean(routeSummary.droppedNearHomeStopForGoal) || effectiveArrivalSoc < 50);
  const showChargeAtDestNote =
    !loading &&
    tripType === 'one-way' &&
    Boolean(routeSummary.hasDestinationCharging) &&
    !routeSummary.homeChargingActive &&
    !routeSummary.cannotCompleteSafely &&
    effectiveArrivalSoc >= 10;

  const lowestDisplay = Math.max(0, routeSummary.lowestPointSoc);
  const warningText = routeSummary.cannotCompleteSafely
    ? `Can't do this trip safely with the available chargers (lowest battery: ${lowestDisplay}%).`
    : belowGoal
      ? `Estimated arrival is ${effectiveArrivalSoc}%, below your ${targetDestinationSoc}% goal.`
      : routeSummary.recommendedMinStartingSoc > startingSoc && routeSummary.recommendedMinStartingSoc <= 100
        ? `Battery drops close to 10%. Try starting with at least ${routeSummary.recommendedMinStartingSoc}%.`
        : 'Battery drops low on this route.';

  const sentences = useMemo(() => splitSentences(explanation), [explanation]);
  const hasMoreTips = sentences.length > 3;
  const displayedTips = showAllTips ? explanation : sentences.slice(0, 3).join(' ');

  const googleMapsUrl = useMemo(() => {
    const base = 'https://www.google.com/maps/dir/?api=1';
    const origParam = `&origin=${encodeURIComponent(origin)}`;
    const destParam = `&destination=${encodeURIComponent(tripType === 'two-way' ? origin : destination)}`;

    const waypoints: string[] = routeSummary.stops.map(
      s => `${s.station.position.lat},${s.station.position.lng}`
    );
    if (tripType === 'two-way' && destination) {
      const midIdx = routeSummary.outboundStops.length;
      const turnaroundLoc = destCoords ? `${destCoords.lat},${destCoords.lng}` : destination;
      waypoints.splice(midIdx, 0, turnaroundLoc);
    }

    const wpParam = waypoints.length > 0 ? `&waypoints=${encodeURIComponent(waypoints.join('|'))}` : '';
    return `${base}${origParam}${destParam}${wpParam}&travelmode=driving`;
  }, [origin, destination, destCoords, tripType, routeSummary.stops, routeSummary.outboundStops.length]);

  if (!origin || !destination) {
    return null;
  }

  const showTimeline = routeSummary.stops.length > 0 || borderInfo.crossesBorder;
  const outboundBorderLabel =
    borderInfo.originCountry === 'CA' ? 'Canada → US' : 'US → Canada';
  const returnBorderLabel =
    borderInfo.destCountry === 'US' ? 'US → Canada' : 'Canada → US';

  // Determine exact placement of border crossing row in outbound & return legs
  const outboundBorderInsertIdx = borderInfo.crossesBorder
    ? (() => {
        const idx = routeSummary.outboundStops.findIndex(
          s => detectNorthAmericaCountry(s.station.address, s.station.position) === borderInfo.destCountry
        );
        return idx === -1 ? routeSummary.outboundStops.length : idx;
      })()
    : -1;

  const returnBorderInsertIdx =
    borderInfo.crossesBorder && tripType === 'two-way'
      ? (() => {
          const idx = routeSummary.returnStops.findIndex(
            s => detectNorthAmericaCountry(s.station.address, s.station.position) === borderInfo.originCountry
          );
          return idx === -1 ? routeSummary.returnStops.length : idx;
        })()
      : -1;

  const renderStopRow = (stop: typeof routeSummary.stops[number], stopNumber: number, keyStr: string) => {
    const isSelected = selectedStationId === stop.station.id;
    const arrivalDisplay = stop.arrivalSoc <= 0 ? '0%' : `${stop.arrivalSoc}%`;

    return (
      <button
        key={keyStr}
        type="button"
        onClick={() => onSelectStation(stop.station.id)}
        className={`relative w-full min-h-[44px] text-left rounded-xl p-2.5 -ml-2.5 pl-2.5 transition-colors cursor-pointer block ${
          isSelected
            ? 'bg-cyan-500/10'
            : 'hover:bg-slate-50 dark:hover:bg-[#111a2e]'
        }`}
      >
        <span
          className={`absolute -left-[22px] top-3 w-7 h-7 rounded-full flex items-center justify-center text-[13px] font-semibold tabular-nums ${
            isSelected
              ? 'bg-cyan-400 text-slate-950'
              : 'bg-cyan-500 text-slate-950'
          }`}
        >
          {stopNumber}
        </span>

        <div className="space-y-1">
          <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 break-words">
            {stop.station.name}
          </div>

          <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatDistance(stop.distanceFromOriginMiles, distanceUnit)} from start
          </div>

          <div className="text-[12px] text-slate-500 dark:text-slate-400 line-clamp-1 break-words">
            {stop.station.address}
          </div>

          <div className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
            {stop.station.totalStalls > 0 ? `${stop.station.totalStalls} stalls · ` : ''}
            up to {Math.min(stop.station.speedKw, specs.maxChargeRateKw)} kW for your car
            {stop.station.hours && !/24 hours/i.test(stop.station.hours) ? ` · ${stop.station.hours}` : ''}
          </div>

          <div className="text-[12px] text-slate-500 dark:text-slate-400">
            {stop.station.pricingText ? stop.station.pricingText : 'Price shown in the Tesla app'}
          </div>

          <div className="text-[14px] text-slate-800 dark:text-slate-200 tabular-nums">
            Arrive {arrivalDisplay} → charge to {stop.targetDepartureSoc}% · {stop.estimatedChargeMinutes} min
          </div>

          {stop.arrivalSoc >= 20 && stop.arrivalSoc <= 25 && (
            <div className="text-[12px] text-amber-600 dark:text-amber-400">
              Tight margin — precondition before arriving
            </div>
          )}

          {stop.targetDepartureSoc > 80 && (
            <div className="text-[12px] text-amber-600 dark:text-amber-400">
              {tripType === 'two-way'
                ? `Needed to get home at ${targetDestinationSoc}% · charging slows above 80%`
                : `Needed to arrive at ${targetDestinationSoc}% · charging slows above 80%`}
            </div>
          )}

          <div>
            {stop.station.plugAndCharge && specs.plugAndChargeSupported ? (
              <span className="inline-block text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
                Plug and Charge
              </span>
            ) : (
              <span className="inline-block text-[12px] font-semibold text-amber-600 dark:text-amber-400">
                Needs Tesla app
              </span>
            )}
          </div>
        </div>
      </button>
    );
  };

  const renderBorderRow = (directionLabel: string, keyStr: string) => (
    <div key={keyStr} className="relative flex items-start justify-between gap-2 min-h-[36px] py-1">
      <span
        className="absolute -left-8 top-1 w-7 h-7 rounded-full bg-slate-100 dark:bg-[#111a2e] border border-slate-300 dark:border-slate-700 flex items-center justify-center"
        aria-hidden="true"
      >
        <ShieldAlert className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
      </span>
      <div className="min-w-0">
        <div className="text-[14px] font-semibold text-slate-800 dark:text-slate-200 leading-snug">
          Border crossing
        </div>
        <div className="text-[12px] text-slate-500 dark:text-slate-400">
          {directionLabel} · wait times vary
        </div>
      </div>
      <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-0.5">
        ~30 min
      </div>
    </div>
  );

  return (
    <section className="bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
      {loading ? (
        <div className="py-8 text-center space-y-2">
          <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-[15px] text-slate-600 dark:text-slate-300">
            Calculating route and charging stops...
          </p>
        </div>
      ) : (
        <>
          {/* 1. Hero Line (ONLY place stop count / No stops needed appears on the page) */}
          {routeSummary.isDirectRoute ? (
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <div className="text-[24px] sm:text-[28px] font-semibold leading-tight text-slate-900 dark:text-slate-100">
                  No stops needed
                </div>
                <div className="text-[13px] text-slate-500 dark:text-slate-400">
                  Drive straight there
                </div>
              </div>
            </div>
          ) : routeSummary.stops.length > 0 ? (
            <div className="flex items-baseline gap-2.5">
              <span className="text-[32px] font-semibold tabular-nums leading-none text-cyan-600 dark:text-cyan-400">
                {routeSummary.stops.length}
              </span>
              <span className="text-[22px] font-semibold leading-tight text-slate-900 dark:text-slate-100">
                {routeSummary.stops.length === 1 ? 'charging stop' : 'charging stops'}
              </span>
            </div>
          ) : allStations.length > 0 && filteredStations.length === 0 ? (
            <div className="space-y-2">
              <div className="text-[20px] font-semibold text-slate-900 dark:text-slate-100">
                No chargers match your filters
              </div>
              <button
                type="button"
                onClick={onResetFilters}
                className="min-h-[44px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[14px] transition-colors cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="text-[20px] font-semibold text-slate-900 dark:text-slate-100">
              No corridor stations found
            </div>
          )}

          {/* 2. Stat Tiles */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
              <div className="text-[13px] text-slate-500 dark:text-slate-400">
                You'll arrive at
              </div>
              <div className={`text-[20px] font-semibold tabular-nums mt-0.5 ${
                belowGoal
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}>
                {effectiveArrivalSoc}%
              </div>
              {tripType === 'two-way' && (
                <div className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  Turnaround {routeSummary.destinationArrivalSoc}%
                </div>
              )}
            </div>

            <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
              <div className="text-[13px] text-slate-500 dark:text-slate-400">
                Distance
              </div>
              <div className="text-[20px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {formatDistance(routeSummary.totalDistanceMiles, distanceUnit)}
              </div>
            </div>

            {routeSummary.stops.length > 0 && (
              <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
                <div className="text-[13px] text-slate-500 dark:text-slate-400">
                  Charging time
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                  <span className="text-[20px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDuration(sumStopChargeMinutes)}
                  </span>
                  {isColdWeatherActive && (
                    <span className="text-[12px] text-slate-500 dark:text-slate-400">
                      (cold weather)
                    </span>
                  )}
                </div>
              </div>
            )}

            {(routeSummary.stops.length > 0 || borderInfo.crossesBorder) && (
              <div className={`bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3 ${routeSummary.stops.length === 0 ? 'col-span-2' : ''}`}>
                <div className="text-[13px] text-slate-500 dark:text-slate-400">
                  Total trip time
                </div>
                <div className="text-[20px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatDuration(totalTripMinutes)}
                </div>
                {borderInfo.crossesBorder && (
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Includes {borderInfo.totalBorderMinutes} min border ({borderInfo.crossingCount}×30 min, varies)
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Amber Warning Line */}
          {showWarning && (
            <div className="flex items-start gap-2.5 bg-amber-500/10 text-amber-700 dark:text-amber-300 rounded-xl px-3 py-2.5 text-[13px]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{warningText}</span>
            </div>
          )}

          {/* Home charging note */}
          {showChargeAtHomeNote && (
            <div className="flex items-start gap-2.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl px-3 py-2.5 text-[13px]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>You&apos;ll get home at {effectiveArrivalSoc}% — charge at home.</span>
            </div>
          )}

          {/* Destination charging note (one-way) */}
          {showChargeAtDestNote && (
            <div className="flex items-start gap-2.5 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 rounded-xl px-3 py-2.5 text-[13px]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>You&apos;ll arrive at {effectiveArrivalSoc}% — charge at destination.</span>
            </div>
          )}

          {/* 4. Stop & Border Timeline */}
          {showTimeline && (
            <div className="pt-1">
              <div className="relative pl-8 space-y-4">
                {/* Vertical connector line */}
                <div
                  className="absolute left-[13px] top-3 bottom-3 w-px bg-slate-200 dark:bg-slate-800"
                  aria-hidden="true"
                />

                {/* Start row */}
                <div className="relative flex items-start justify-between gap-2 min-h-[36px] pt-0.5">
                  <span
                    className="absolute -left-8 top-0.5 w-7 h-7 rounded-full bg-emerald-500/15 border border-emerald-500 flex items-center justify-center"
                    aria-hidden="true"
                  >
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                  </span>
                  <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 break-words min-w-0">
                    {shortOrigin}
                  </div>
                  <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-0.5">
                    Start · {startingSoc}%
                  </div>
                </div>

                {/* Outbound Charging Stops + Border Crossing */}
                {routeSummary.outboundStops.map((stop, idx) => (
                  <React.Fragment key={`${stop.station.id}-out-wrap-${idx}`}>
                    {borderInfo.crossesBorder && idx === outboundBorderInsertIdx &&
                      renderBorderRow(outboundBorderLabel, 'border-outbound')}
                    {renderStopRow(stop, idx + 1, `${stop.station.id}-out-${idx}`)}
                  </React.Fragment>
                ))}
                {borderInfo.crossesBorder &&
                  outboundBorderInsertIdx === routeSummary.outboundStops.length &&
                  renderBorderRow(outboundBorderLabel, 'border-outbound-end')}

                {/* Turnaround row (Round trip only) */}
                {tripType === 'two-way' && (
                  <div className="relative flex items-start justify-between gap-2 min-h-[36px] pt-0.5">
                    <span
                      className="absolute -left-8 top-0.5 w-7 h-7 rounded-full bg-amber-500/15 border border-amber-500 flex items-center justify-center"
                      aria-hidden="true"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    </span>
                    <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 break-words min-w-0">
                      {shortDestination}
                    </div>
                    <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-0.5">
                      Turnaround · {routeSummary.destinationArrivalSoc}%
                    </div>
                  </div>
                )}

                {/* Return Charging Stops + Border Crossing (Round trip only) */}
                {tripType === 'two-way' && routeSummary.returnStops.map((stop, idx) => (
                  <React.Fragment key={`${stop.station.id}-ret-wrap-${idx}`}>
                    {borderInfo.crossesBorder && idx === returnBorderInsertIdx &&
                      renderBorderRow(returnBorderLabel, 'border-return')}
                    {renderStopRow(
                      stop,
                      routeSummary.outboundStops.length + idx + 1,
                      `${stop.station.id}-ret-${idx}`
                    )}
                  </React.Fragment>
                ))}
                {tripType === 'two-way' &&
                  borderInfo.crossesBorder &&
                  returnBorderInsertIdx === routeSummary.returnStops.length &&
                  renderBorderRow(returnBorderLabel, 'border-return-end')}

                {/* Final endpoint row (Home for round trip, Destination for one-way) */}
                <div className="relative flex items-start justify-between gap-2 min-h-[36px] pt-0.5">
                  <span
                    className={`absolute -left-8 top-0.5 w-7 h-7 rounded-full border flex items-center justify-center ${
                      tripType === 'two-way'
                        ? 'bg-emerald-500/15 border-emerald-500'
                        : 'bg-red-500/15 border-red-500'
                    }`}
                    aria-hidden="true"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        tripType === 'two-way' ? 'bg-emerald-500' : 'bg-red-500'
                      }`}
                    />
                  </span>
                  <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2 break-words min-w-0">
                    {tripType === 'two-way' ? shortOrigin : shortDestination}
                  </div>
                  <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 pt-0.5">
                    {tripType === 'two-way' ? 'Home' : 'Arrive'} · {effectiveArrivalSoc}%
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. Compact Map Preview (160px tall, tap to expand) */}
          <RouteMap
            originName={origin}
            destinationName={destination}
            originCoords={originCoords}
            destCoords={destCoords}
            allCorridorStations={mapCorridorStations}
            calculatedStops={routeSummary.stops}
            isDirectRoute={routeSummary.isDirectRoute}
            targetDestinationSoc={targetDestinationSoc}
            selectedStationId={selectedStationId}
            onSelectStation={onSelectStation}
            tripType={tripType}
            returnArrivalSoc={routeSummary.returnArrivalSoc}
            unit={distanceUnit}
            theme={theme}
            showOptionalStations={showOptionalStations}
            maxChargeRateKw={specs.maxChargeRateKw}
            vehicleModel={specs.model}
            routePath={routePath}
          />

          {/* 6. Collapsible Rows (collapsed by default) */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800">
            {/* Backup chargers (N) */}
            <div>
              <button
                type="button"
                onClick={() => setBackupOpen(!backupOpen)}
                className="w-full min-h-[48px] py-2 flex items-center justify-between text-left text-[15px] font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                aria-expanded={backupOpen}
              >
                <span>Backup chargers ({backupEntries.length})</span>
                {backupOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>

              {backupOpen && (
                <div className="pb-3 space-y-2">
                  <p className="text-[12px] text-slate-500 dark:text-slate-400">
                    Your {specs.model} charges at up to {specs.maxChargeRateKw} kW
                  </p>
                  {backupEntries.length === 0 ? (
                    <p className="text-[13px] text-slate-500 dark:text-slate-400">
                      No backup Superchargers within {formatDistance(10 / KM_PER_MILE, distanceUnit)} of this route.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {backupEntries.map((entry) => {
                        const { station, distFromStartMiles, detourMiles } = entry;
                        return (
                          <button
                            key={station.id}
                            type="button"
                            onClick={() => onSelectStation(station.id)}
                            className={`w-full min-h-[44px] py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                              selectedStationId === station.id
                                ? 'text-cyan-600 dark:text-cyan-400'
                                : 'hover:text-cyan-600 dark:hover:text-cyan-400'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {station.name}
                              </div>
                              <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                                {station.address}
                              </div>
                              <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                {formatDistance(distFromStartMiles, distanceUnit)} from start · {formatDistance(detourMiles, distanceUnit)} detour
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Elevation and energy */}
            {routeSummary.totalDistanceMiles > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setElevationOpen(!elevationOpen)}
                  className="w-full min-h-[48px] py-2 flex items-center justify-between text-left text-[15px] font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                  aria-expanded={elevationOpen}
                >
                  <span>Elevation and energy</span>
                  {elevationOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>

                {elevationOpen && (
                  <div className="pb-4 pt-1">
                    <ElevationProfile
                      originName={origin}
                      destinationName={destination}
                      originCoords={originCoords}
                      destCoords={destCoords}
                      totalDistanceMiles={routeSummary.totalDistanceMiles}
                      calculatedStops={routeSummary.stops}
                      specs={specs}
                      weatherAdjustment={weatherAdjustment}
                      carRangeEstimate={carRangeEstimate}
                      startingSoc={startingSoc}
                      tripType={tripType}
                      unit={distanceUnit}
                      theme={theme}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Charging tips (Gemini) */}
            {explanation && (
              <div>
                <button
                  type="button"
                  onClick={() => setTipsOpen(!tipsOpen)}
                  className="w-full min-h-[48px] py-2 flex items-center justify-between text-left text-[15px] font-semibold text-slate-900 dark:text-slate-100 cursor-pointer"
                  aria-expanded={tipsOpen}
                >
                  <span>Charging tips</span>
                  {tipsOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>

                {tipsOpen && (
                  <div className="pb-3 space-y-2">
                    <p className="text-[15px] leading-relaxed text-slate-700 dark:text-slate-300">
                      {displayedTips}
                    </p>
                    {hasMoreTips && (
                      <button
                        type="button"
                        onClick={() => setShowAllTips(!showAllTips)}
                        className="min-h-[44px] text-[13px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                      >
                        {showAllTips ? 'Show less' : 'Show more'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 7. Bottom Secondary Button: Open in Google Maps */}
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#111a2e] text-slate-900 dark:text-slate-100 font-semibold text-[15px] flex items-center justify-center gap-2 transition-colors"
          >
            <span>Open in Google Maps</span>
            <ExternalLink className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          </a>
        </>
      )}
    </section>
  );
}

