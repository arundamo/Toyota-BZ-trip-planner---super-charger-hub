import React, { useState, useMemo, useEffect } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
  CartesianGrid
} from 'recharts';
import {
  Mountain,
  TrendingUp,
  TrendingDown,
  Zap,
  ArrowRight,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { LatLng, VehicleSpecs, DistanceUnit, WeatherAdjustmentConfig, CarRangeEstimateInput } from '../types';
import { CalculatedStationStop, TripType } from '../utils/routeCalculator';
import {
  sampleRouteElevationPoints,
  buildTerrainSummaryFromElevations,
  ElevationPoint,
  TerrainSummary
} from '../utils/elevationCalculator';
import { getEffectiveConsumptionAndRange, getDrivingModeLabel } from '../data/toyotaModels';

interface ElevationProfileProps {
  originName: string;
  destinationName: string;
  originCoords: LatLng | null;
  destCoords: LatLng | null;
  totalDistanceMiles: number;
  calculatedStops: CalculatedStationStop[];
  specs: VehicleSpecs;
  weatherAdjustment?: WeatherAdjustmentConfig;
  carRangeEstimate?: CarRangeEstimateInput | null;
  startingSoc: number;
  tripType: TripType;
  unit: DistanceUnit;
  theme?: 'light' | 'dark';
}

export const ElevationProfile: React.FC<ElevationProfileProps> = ({
  originCoords,
  destCoords,
  totalDistanceMiles,
  calculatedStops,
  specs,
  weatherAdjustment,
  carRangeEstimate,
  startingSoc,
  tripType,
  unit,
  theme = 'dark'
}) => {
  const [activeLegView, setActiveLegView] = useState<'full' | 'outbound' | 'return'>('full');
  const [calcDetailsOpen, setCalcDetailsOpen] = useState(false);
  const [realElevations, setRealElevations] = useState<number[] | null>(null);
  const [elevLoading, setElevLoading] = useState<boolean>(true);
  const [elevError, setElevError] = useState<boolean>(false);

  const sampledPoints = useMemo(() => {
    return sampleRouteElevationPoints(
      originCoords,
      destCoords,
      totalDistanceMiles,
      calculatedStops,
      tripType
    );
  }, [originCoords, destCoords, totalDistanceMiles, calculatedStops, tripType]);

  const pointsKey = useMemo(() => {
    if (sampledPoints.length === 0) return '';
    return sampledPoints.map(p => `${p.lat},${p.lng}`).join('|');
  }, [sampledPoints]);

  useEffect(() => {
    if (!pointsKey || sampledPoints.length < 2) {
      setRealElevations(null);
      setElevLoading(false);
      setElevError(true);
      return;
    }

    let cancelled = false;
    setElevLoading(true);
    setElevError(false);

    (async () => {
      try {
        const res = await fetch('/api/elevation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            points: sampledPoints.map(p => ({ lat: p.lat, lng: p.lng }))
          })
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        if (
          !Array.isArray(data?.elevations) ||
          data.elevations.length !== sampledPoints.length ||
          data.elevations.some((v: any) => typeof v !== 'number' || !Number.isFinite(v))
        ) {
          throw new Error('Invalid elevation payload');
        }
        if (!cancelled) {
          setRealElevations(data.elevations);
          setElevLoading(false);
          setElevError(false);
        }
      } catch {
        if (!cancelled) {
          setRealElevations(null);
          setElevLoading(false);
          setElevError(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pointsKey, sampledPoints]);

  const effectiveConsumptionInfo = useMemo(() => {
    return getEffectiveConsumptionAndRange(specs, startingSoc, weatherAdjustment, carRangeEstimate);
  }, [specs, startingSoc, weatherAdjustment, carRangeEstimate]);

  const terrainSummary: TerrainSummary | null = useMemo(() => {
    if (!realElevations) return null;
    return buildTerrainSummaryFromElevations(
      sampledPoints,
      realElevations,
      specs,
      startingSoc,
      tripType,
      weatherAdjustment,
      carRangeEstimate
    );
  }, [sampledPoints, realElevations, specs, startingSoc, tripType, weatherAdjustment, carRangeEstimate]);

  const displayPoints = useMemo(() => {
    if (!terrainSummary) return [];
    if (tripType !== 'two-way' || activeLegView === 'full') {
      return terrainSummary.points;
    }
    if (activeLegView === 'outbound') {
      return terrainSummary.outboundPoints;
    }
    return terrainSummary.returnPoints;
  }, [terrainSummary, activeLegView, tripType]);

  const isKm = unit === 'km';
  const elevUnitLabel = isKm ? 'm' : 'ft';
  const distUnitLabel = isKm ? 'km' : 'mi';
  const consumptionUnitLabel = isKm ? 'kWh/100km' : 'Wh/mi';

  const chartData = useMemo(() => {
    return displayPoints.map((pt, idx) => {
      const windowVals: number[] = [];
      for (let j = 0; j < displayPoints.length; j++) {
        const other = displayPoints[j];
        if (other.legType === pt.legType && Math.abs(other.distanceKm - pt.distanceKm) <= 2.5) {
          windowVals.push(isKm ? other.predictedKwhPer100Km : other.predictedWhPerMile);
        }
      }
      if (windowVals.length < 2) {
        windowVals.length = 0;
        for (let k = Math.max(0, idx - 1); k <= Math.min(displayPoints.length - 1, idx + 1); k++) {
          const other = displayPoints[k];
          if (other.legType === pt.legType) {
            windowVals.push(isKm ? other.predictedKwhPer100Km : other.predictedWhPerMile);
          }
        }
      }
      const rawAvg = windowVals.reduce((a, b) => a + b, 0) / Math.max(1, windowVals.length);
      const smoothedConsumption = isKm ? Number(rawAvg.toFixed(1)) : Math.round(rawAvg);

      return {
        index: idx,
        distance: isKm ? pt.distanceKm : pt.distanceMiles,
        elevation: isKm ? pt.elevationMeters : pt.elevationFeet,
        grade: pt.gradePercent,
        predictedConsumption: isKm ? pt.predictedKwhPer100Km : pt.predictedWhPerMile,
        smoothedConsumption,
        baselineConsumption: isKm ? pt.baselineKwhPer100Km : pt.baselineWhPerMile,
        soc: pt.batterySoc,
        deltaPercent: pt.consumptionDeltaPercent,
        station: pt.stationStop,
        isStation: pt.isStationStop,
        legType: pt.legType,
        rawPoint: pt
      };
    });
  }, [displayPoints, isKm]);

  const stationDots = useMemo(() => {
    return chartData.filter(d => d.isStation && d.station);
  }, [chartData]);

  const elevations = chartData.map(d => d.elevation);
  const minElev = elevations.length ? Math.min(...elevations) : 0;
  const maxElev = elevations.length ? Math.max(...elevations) : 100;
  const elevPadding = Math.max(30, (maxElev - minElev) * 0.18);
  const elevDomain = [
    Math.max(0, Math.floor((minElev - elevPadding) / 20) * 20),
    Math.ceil((maxElev + elevPadding) / 20) * 20
  ];

  const consumptions = chartData.map(d => d.smoothedConsumption);
  const minCons = consumptions.length ? Math.min(...consumptions) : 100;
  const maxCons = consumptions.length ? Math.max(...consumptions) : 350;
  const consPadding = Math.max(15, (maxCons - minCons) * 0.2);
  const consDomain = [
    Math.max(0, Math.floor((minCons - consPadding) / 10) * 10),
    Math.ceil((maxCons + consPadding) / 10) * 10
  ];

  const baselineValue = terrainSummary
    ? (isKm
        ? terrainSummary.baselineConsumptionKwhPer100Km
        : terrainSummary.baselineConsumptionWhPerMile)
    : 0;

  const isDark = theme === 'dark';

  if (elevLoading) {
    return (
      <div className="py-6 text-center space-y-2">
        <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-[13px] text-slate-500 dark:text-slate-400">
          Loading elevation data...
        </p>
      </div>
    );
  }

  if (elevError || !terrainSummary || displayPoints.length === 0) {
    return (
      <p className="py-3 text-[13px] text-slate-500 dark:text-slate-400">
        Elevation unavailable
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/* Round-trip leg selector (only when two-way) */}
      {tripType === 'two-way' && (
        <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveLegView('full')}
            className={`min-h-[38px] px-3 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeLegView === 'full'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Round trip
          </button>
          <button
            type="button"
            onClick={() => setActiveLegView('outbound')}
            className={`min-h-[38px] px-3 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeLegView === 'outbound'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Outbound
          </button>
          <button
            type="button"
            onClick={() => setActiveLegView('return')}
            className={`min-h-[38px] px-3 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeLegView === 'return'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Return
          </button>
        </div>
      )}

      {/* Terrain Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Total ascent</div>
          <div className="text-[16px] font-semibold tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
            +{isKm ? terrainSummary.totalAscentMeters : terrainSummary.totalAscentFeet} {elevUnitLabel}
          </div>
          <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
            Max +{terrainSummary.maxUphillGrade}%
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Total descent</div>
          <div className="text-[16px] font-semibold tabular-nums text-cyan-600 dark:text-cyan-400 mt-0.5">
            -{isKm ? terrainSummary.totalDescentMeters : terrainSummary.totalDescentFeet} {elevUnitLabel}
          </div>
          <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
            Max {terrainSummary.maxDownhillGrade}%
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Terrain impact</div>
          <div className={`text-[16px] font-semibold tabular-nums mt-0.5 ${
            terrainSummary.terrainEnergyDeltaKwh > 0.1
              ? 'text-amber-600 dark:text-amber-400'
              : terrainSummary.terrainEnergyDeltaKwh < -0.1
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-900 dark:text-slate-100'
          }`}>
            {terrainSummary.terrainEnergyDeltaKwh > 0 ? `+${terrainSummary.terrainEnergyDeltaKwh}` : terrainSummary.terrainEnergyDeltaKwh} kWh
          </div>
          <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {isKm
              ? (terrainSummary.terrainRangeDeltaKm > 0 ? `+${terrainSummary.terrainRangeDeltaKm} km` : `${terrainSummary.terrainRangeDeltaKm} km`)
              : (terrainSummary.terrainRangeDeltaMiles > 0 ? `+${terrainSummary.terrainRangeDeltaMiles} mi` : `${terrainSummary.terrainRangeDeltaMiles} mi`)
            } range
          </div>
        </div>

        <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
          <div className="text-[12px] text-slate-500 dark:text-slate-400">Average draw</div>
          <div className="text-[16px] font-semibold tabular-nums text-cyan-700 dark:text-cyan-400 mt-0.5">
            {isKm ? terrainSummary.avgConsumptionKwhPer100Km : terrainSummary.avgConsumptionWhPerMile} {consumptionUnitLabel}
          </div>
          <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Flat: {Math.round(baselineValue)}
          </div>
        </div>
      </div>

      {/* Chart Legend */}
      <div className="flex flex-wrap items-center gap-4 text-[12px] text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-cyan-500 inline-block" />
          <span>Elevation ({elevUnitLabel})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-amber-500 inline-block" />
          <span>Predicted draw ({consumptionUnitLabel})</span>
        </div>
        {stationDots.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 border border-white inline-block" />
            <span>Charging stop ({stationDots.length})</span>
          </div>
        )}
      </div>

      {/* Recharts Chart (Both Elevation + Consumption always shown) */}
      <div className="relative w-full h-[240px] sm:h-[280px] rounded-xl overflow-hidden bg-slate-50 dark:bg-[#080d1a] border border-slate-200 dark:border-slate-800 p-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 22, right: 20, left: 6, bottom: 6 }}
          >
            <defs>
              <linearGradient id="elevationGradClean" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid stroke={isDark ? '#1e293b' : '#e2e8f0'} strokeDasharray="3 3" vertical={false} />

            <XAxis
              dataKey="distance"
              type="number"
              domain={['dataMin', 'dataMax']}
              tick={{ fill: isDark ? '#94a3b8' : '#64748b', fontSize: 11 }}
              tickFormatter={(val) => `${Math.round(Number(val))} ${distUnitLabel}`}
              stroke={isDark ? '#334155' : '#cbd5e1'}
              minTickGap={35}
            />

            <YAxis
              yAxisId="elevAxis"
              orientation="left"
              domain={elevDomain}
              tick={{ fill: '#06b6d4', fontSize: 11 }}
              tickFormatter={(val) => `${Math.round(Number(val))} ${elevUnitLabel}`}
              stroke={isDark ? '#0e7490' : '#0891b2'}
              width={52}
            />

            <YAxis
              yAxisId="consAxis"
              orientation="right"
              domain={consDomain}
              tick={{ fill: '#f59e0b', fontSize: 11 }}
              tickFormatter={(val) => `${Math.round(Number(val))}`}
              stroke="#d97706"
              width={42}
            />

            <ReferenceLine
              yAxisId="consAxis"
              y={baselineValue}
              stroke={isDark ? '#64748b' : '#94a3b8'}
              strokeDasharray="4 4"
            />

            {tripType === 'two-way' && activeLegView === 'full' && terrainSummary.outboundPoints.length > 0 && (
              <ReferenceLine
                yAxisId="elevAxis"
                x={
                  isKm
                    ? terrainSummary.outboundPoints[terrainSummary.outboundPoints.length - 1]?.distanceKm
                    : terrainSummary.outboundPoints[terrainSummary.outboundPoints.length - 1]?.distanceMiles
                }
                stroke="#64748b"
                strokeDasharray="3 3"
                label={{
                  value: 'Turnaround',
                  position: 'top',
                  fill: isDark ? '#94a3b8' : '#475569',
                  fontSize: 10,
                  fontWeight: 600
                }}
              />
            )}

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const data = payload[0].payload;
                const pt: ElevationPoint = data.rawPoint;
                const isClimb = pt.gradePercent > 0.5;
                const isDescent = pt.gradePercent < -0.5;

                return (
                  <div className="bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-700 p-3 rounded-xl shadow-lg text-[12px] min-w-[200px] text-slate-900 dark:text-slate-100">
                    <div className="font-semibold text-cyan-700 dark:text-cyan-400 pb-1.5 mb-1.5 border-b border-slate-200 dark:border-slate-800">
                      {isKm ? `${Math.round(pt.distanceKm)} km` : `${Math.round(pt.distanceMiles)} mi`} · {pt.legType === 'return' ? 'Return' : 'Outbound'}
                    </div>
                    <div className="space-y-1 tabular-nums">
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Mountain className="h-3 w-3 text-cyan-500" />
                          Elevation
                        </span>
                        <span className="font-semibold">{isKm ? `${pt.elevationMeters} m` : `${pt.elevationFeet} ft`}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          {isClimb ? (
                            <TrendingUp className="h-3 w-3 text-amber-500" />
                          ) : isDescent ? (
                            <TrendingDown className="h-3 w-3 text-cyan-500" />
                          ) : (
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                          )}
                          Grade
                        </span>
                        <span className={`font-semibold ${isClimb ? 'text-amber-600 dark:text-amber-400' : isDescent ? 'text-cyan-600 dark:text-cyan-400' : ''}`}>
                          {pt.gradePercent > 0 ? `+${pt.gradePercent}%` : `${pt.gradePercent}%`}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Zap className="h-3 w-3 text-amber-500" />
                          Draw
                        </span>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          {isKm ? `${pt.predictedKwhPer100Km} kWh/100km` : `${pt.predictedWhPerMile} Wh/mi`}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500 dark:text-slate-400">Battery SoC</span>
                        <span className="font-semibold text-cyan-700 dark:text-cyan-400">{pt.batterySoc}%</span>
                      </div>
                      {pt.stationStop && (
                        <div className="pt-1.5 mt-1.5 border-t border-slate-200 dark:border-slate-800 text-cyan-700 dark:text-cyan-300 font-semibold">
                          Stop {pt.stationStop.stopIndex + 1}: {pt.stationStop.station.name} (Arrive {pt.stationStop.arrivalSoc}%)
                        </div>
                      )}
                    </div>
                  </div>
                );
              }}
            />

            <Area
              yAxisId="elevAxis"
              type="monotone"
              dataKey="elevation"
              stroke="#06b6d4"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#elevationGradClean)"
              isAnimationActive={false}
            />

            <Line
              yAxisId="consAxis"
              type="monotone"
              dataKey="smoothedConsumption"
              stroke="#f59e0b"
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />

            {stationDots.map((dot, idx) => (
              <ReferenceLine
                key={`station-line-${idx}`}
                yAxisId="elevAxis"
                x={dot.distance}
                stroke="#06b6d4"
                strokeDasharray="2 2"
                label={{
                  value: `Stop ${(dot.station?.stopIndex ?? idx) + 1}`,
                  position: 'top',
                  fill: '#06b6d4',
                  fontSize: 10,
                  fontWeight: 600
                }}
              />
            ))}

            {stationDots.map((dot, idx) => (
              <ReferenceDot
                key={`station-dot-${idx}`}
                yAxisId="elevAxis"
                x={dot.distance}
                y={dot.elevation}
                r={5.5}
                fill="#06b6d4"
                stroke="#ffffff"
                strokeWidth={2}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Collapsed "How this is calculated" link */}
      <div>
        <button
          type="button"
          onClick={() => setCalcDetailsOpen(!calcDetailsOpen)}
          className="min-h-[44px] inline-flex items-center gap-1.5 text-[13px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
          aria-expanded={calcDetailsOpen}
        >
          <span>How this is calculated</span>
          {calcDetailsOpen ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>

        {calcDetailsOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-[13px] text-slate-600 dark:text-slate-400">
            {effectiveConsumptionInfo.usingCarRangeEstimate && (
              <div className="sm:col-span-2 bg-slate-50 dark:bg-[#111a2e] p-3 rounded-xl space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Zap className="h-4 w-4 text-cyan-500" />
                  <span>Using your car&apos;s estimate</span>
                </div>
                <p className="leading-relaxed">
                  Baseline draw ({effectiveConsumptionInfo.carRangeEvaluation.roundedKwhPer100Km} kWh/100km,{' '}
                  {getDrivingModeLabel(effectiveConsumptionInfo.carRangeEvaluation.drivingMode)}) comes from your entered car range without applying the weather adjustment. Terrain gains and regenerative braking are added on top.
                </p>
              </div>
            )}

            <div className="bg-slate-50 dark:bg-[#111a2e] p-3 rounded-xl space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <TrendingUp className="h-4 w-4 text-amber-500" />
                <span>Uphill climb load</span>
              </div>
              <p className="leading-relaxed">
                Climbing adds roughly +6.4 Wh per vertical meter of gain. On steeper grades, consumption rises toward{' '}
                {isKm
                  ? `${Math.round(terrainSummary.baselineConsumptionKwhPer100Km * 1.35)} kWh/100km`
                  : `${Math.round(terrainSummary.baselineConsumptionWhPerMile * 1.35)} Wh/mi`}
                .
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-[#111a2e] p-3 rounded-xl space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <TrendingDown className="h-4 w-4 text-emerald-500" />
                <span>Downhill regenerative braking</span>
              </div>
              <p className="leading-relaxed">
                The inverter recovers kinetic energy on descents at ~72% efficiency, returning energy to the {specs.batteryCapacityKwh} kWh battery on sustained grades over 3%.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

