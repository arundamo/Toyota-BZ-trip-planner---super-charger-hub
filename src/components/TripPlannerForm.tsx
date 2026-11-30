import React, { useState, useRef, useEffect } from 'react';
import {
  MapPin,
  Navigation,
  ArrowUpDown,
  Minus,
  Plus,
  AlertTriangle
} from 'lucide-react';
import { LatLng, DistanceUnit, RecentDrivingMode } from '../types';
import { TripType } from '../utils/routeCalculator';
import { formatDistance } from '../utils/unitConverter';
import { formatShortPlaceName } from '../utils/placeName';
import { EvaluatedCarRangeEstimate } from '../data/toyotaModels';
import LocationInput from './LocationInput';

export interface RecentTrip {
  origin: string;
  destination: string;
  originCoords?: LatLng | null;
  destCoords?: LatLng | null;
}

interface TripPlannerFormProps {
  originInput: string;
  destInput: string;
  setOriginInput: (val: string) => void;
  setDestInput: (val: string) => void;
  originCoords: LatLng | null;
  destCoords: LatLng | null;
  setOriginCoords: (coords: LatLng | null) => void;
  setDestCoords: (coords: LatLng | null) => void;
  triggerSwap: () => void;
  handleFormSubmit: (e: React.FormEvent) => void;
  loading: boolean;
  tripType: TripType;
  setTripType: (type: TripType) => void;
  hasDestinationCharging: boolean;
  setHasDestinationCharging: (val: boolean) => void;
  startingSoc: number;
  setStartingSoc: (soc: number) => void;
  targetDestinationSoc: number;
  setTargetDestinationSoc: (soc: number) => void;
  startingRangeMiles: number;
  isWinterActive: boolean;
  homeChargingActive: boolean;
  destChargingSafetyActive?: boolean;
  distanceUnit: DistanceUnit;
  carRangeInput: string;
  setCarRangeInput: (val: string) => void;
  recentDriving: RecentDrivingMode;
  setRecentDriving: (mode: RecentDrivingMode) => void;
  carRangeStatus: EvaluatedCarRangeEstimate;
  recentTrips: RecentTrip[];
  onSelectRecentTrip: (trip: RecentTrip) => void;
}

const BATTERY_NOW_PRESETS = [50, 70, 80, 90, 100];
const ARRIVE_WITH_PRESETS = [20, 30, 50, 70, 80];
const MIN_AT_HOME_PRESETS = [10, 15, 20, 30, 50];

export default function TripPlannerForm({
  originInput,
  destInput,
  setOriginInput,
  setDestInput,
  setOriginCoords,
  setDestCoords,
  triggerSwap,
  handleFormSubmit,
  loading,
  tripType,
  setTripType,
  hasDestinationCharging,
  setHasDestinationCharging,
  startingSoc,
  setStartingSoc,
  targetDestinationSoc,
  setTargetDestinationSoc,
  startingRangeMiles,
  isWinterActive,
  homeChargingActive,
  destChargingSafetyActive = false,
  distanceUnit,
  carRangeInput,
  setCarRangeInput,
  recentDriving,
  setRecentDriving,
  carRangeStatus,
  recentTrips,
  onSelectRecentTrip
}: TripPlannerFormProps) {
  const hasCarRangeFilled = carRangeInput.trim().length > 0;
  const safetyMinActive = homeChargingActive || destChargingSafetyActive;
  const [openPicker, setOpenPicker] = useState<'start' | 'arrive' | null>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (pickerContainerRef.current && !pickerContainerRef.current.contains(e.target as Node)) {
        setOpenPicker(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const stepBatteryNow = (delta: number) => {
    setStartingSoc(Math.min(100, Math.max(10, startingSoc + delta)));
  };

  const stepArriveWith = (delta: number) => {
    setTargetDestinationSoc(Math.min(95, Math.max(10, targetDestinationSoc + delta)));
  };

  return (
    <section className="bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <form onSubmit={handleFormSubmit} className="space-y-3">
        {/* Stacked From & To with Swap button */}
        <div className="relative space-y-2">
          <LocationInput
            id="origin-input"
            label="From"
            icon={<MapPin className="h-4 w-4" />}
            placeholder="Starting city or address"
            value={originInput}
            onChange={(val, coords) => {
              setOriginInput(val);
              if (coords !== undefined) setOriginCoords(coords);
            }}
            onSelectLocation={(val, coords) => {
              setOriginInput(val);
              setOriginCoords(coords);
            }}
            enableCurrentLocation={true}
            required
          />

          <div className="flex justify-center -my-1 relative z-10">
            <button
              type="button"
              onClick={triggerSwap}
              className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-[#111a2e] border border-slate-200 dark:border-slate-800 hover:border-cyan-500 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer flex items-center justify-center"
              title="Swap origin and destination"
              aria-label="Swap origin and destination"
            >
              <ArrowUpDown className="h-4 w-4" />
            </button>
          </div>

          <LocationInput
            id="dest-input"
            label="To"
            icon={<Navigation className="h-4 w-4" />}
            placeholder="Destination city or address"
            value={destInput}
            onChange={(val, coords) => {
              setDestInput(val);
              if (coords !== undefined) setDestCoords(coords);
            }}
            onSelectLocation={(val, coords) => {
              setDestInput(val);
              setDestCoords(coords);
            }}
            enableCurrentLocation={true}
            required
          />
        </div>

        {/* Side-by-side Battery now and Arrive with tiles */}
        <div ref={pickerContainerRef} className="grid grid-cols-2 gap-3">
          {/* Battery now */}
          <div className="relative bg-slate-50 dark:bg-[#111a2e] rounded-xl px-2 py-2.5 sm:p-3 flex flex-col items-center text-center">
            <span className="text-[13px] text-slate-500 dark:text-slate-400">
              Battery now
            </span>
            <div className="flex items-center justify-between w-full mt-1">
              <button
                type="button"
                onClick={() => stepBatteryNow(-5)}
                disabled={startingSoc <= 10}
                className="-ml-1 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                aria-label="Decrease starting battery by 5%"
              >
                <Minus className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setOpenPicker(openPicker === 'start' ? null : 'start')}
                className="min-h-[44px] px-0.5 text-[20px] sm:text-[24px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors cursor-pointer"
                aria-label="Select battery now preset"
              >
                {startingSoc}%
              </button>

              <button
                type="button"
                onClick={() => stepBatteryNow(5)}
                disabled={startingSoc >= 100}
                className="-mr-1 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                aria-label="Increase starting battery by 5%"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <span className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 leading-snug">
              {carRangeStatus.isActive && carRangeStatus.roundedKwhPer100Km !== null ? (
                <>Using your car&apos;s estimate · {carRangeStatus.roundedKwhPer100Km} kWh/100km</>
              ) : (
                <>
                  ≈ {formatDistance(startingRangeMiles, distanceUnit)}
                  {isWinterActive && ' · winter'}
                </>
              )}
            </span>

            {openPicker === 'start' && (
              <div className="absolute left-0 min-w-[180px] sm:right-0 top-full mt-1.5 z-30 bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 grid grid-cols-3 gap-1 shadow-lg">
                {BATTERY_NOW_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setStartingSoc(preset);
                      setOpenPicker(null);
                    }}
                    className={`min-h-[44px] rounded-lg text-[14px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      startingSoc === preset
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Arrive with / Back home with / Min. at home / Min. at arrival */}
          <div className="relative bg-slate-50 dark:bg-[#111a2e] rounded-xl px-2 py-2.5 sm:p-3 flex flex-col items-center text-center">
            <span className="text-[13px] text-slate-500 dark:text-slate-400">
              {homeChargingActive
                ? 'Min. at home'
                : destChargingSafetyActive
                  ? 'Min. at arrival'
                  : tripType === 'two-way'
                    ? 'Back home with'
                    : 'Arrive with'}
            </span>
            <div className="flex items-center justify-between w-full mt-1">
              <button
                type="button"
                onClick={() => stepArriveWith(-5)}
                disabled={targetDestinationSoc <= 10}
                className="-ml-1 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                aria-label="Decrease target arrival battery by 5%"
              >
                <Minus className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setOpenPicker(openPicker === 'arrive' ? null : 'arrive')}
                className="min-h-[44px] px-0.5 text-[20px] sm:text-[24px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors cursor-pointer"
                aria-label="Select arrive with preset"
              >
                {targetDestinationSoc}%
              </button>

              <button
                type="button"
                onClick={() => stepArriveWith(5)}
                disabled={targetDestinationSoc >= 95}
                className="-mr-1 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
                aria-label="Increase target arrival battery by 5%"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <span className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
              {safetyMinActive
                ? 'Safety minimum'
                : tripType === 'two-way'
                  ? 'Goal at home'
                  : 'Goal at arrival'}
            </span>

            {openPicker === 'arrive' && (
              <div className="absolute right-0 min-w-[180px] sm:left-0 top-full mt-1.5 z-30 bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 grid grid-cols-3 gap-1 shadow-lg">
                {(safetyMinActive ? MIN_AT_HOME_PRESETS : ARRIVE_WITH_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setTargetDestinationSoc(preset);
                      setOpenPicker(null);
                    }}
                    className={`min-h-[44px] rounded-lg text-[14px] font-semibold tabular-nums transition-colors cursor-pointer ${
                      targetDestinationSoc === preset
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Optional car range & recent driving */}
        <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="car-range-input"
              className="text-[13px] text-slate-600 dark:text-slate-300"
            >
              Range shown in car (optional)
            </label>
            <div className="relative flex items-center w-32 sm:w-36 shrink-0">
              <input
                id="car-range-input"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                placeholder="e.g. 300"
                value={carRangeInput}
                onChange={(e) => setCarRangeInput(e.target.value)}
                className="w-full min-h-[40px] pl-3 pr-9 rounded-lg bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-700 text-[14px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-cyan-500 transition-colors"
              />
              <span className="absolute right-2.5 text-[12px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none select-none">
                {distanceUnit === 'km' ? 'km' : 'mi'}
              </span>
            </div>
          </div>

          {carRangeStatus.isOutOfRange && (
            <div className="flex items-center gap-1.5 text-[12px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>That range looks off — check the number</span>
            </div>
          )}

          {hasCarRangeFilled && (
            <div className="space-y-1.5 pt-0.5">
              <span className="text-[12px] text-slate-500 dark:text-slate-400 block">
                Recent driving
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-[#0c1322] p-1 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'city', label: 'Mostly city', adj: '+10%' },
                    { id: 'mixed', label: 'Mixed', adj: '+5%' },
                    { id: 'highway', label: 'Mostly highway', adj: '0%' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRecentDriving(opt.id)}
                    className={`min-h-[44px] px-1.5 py-1 rounded-lg text-[12px] leading-tight font-semibold transition-colors cursor-pointer flex flex-col items-center justify-center text-center ${
                      recentDriving === opt.id
                        ? 'bg-cyan-500 text-slate-950'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`text-[11px] tabular-nums ${
                        recentDriving === opt.id
                          ? 'text-slate-900/80'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      ({opt.adj})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Segmented control: One-way | Round trip */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTripType('one-way')}
            className={`min-h-[44px] rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
              tripType === 'one-way'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            One-way
          </button>
          <button
            type="button"
            onClick={() => setTripType('two-way')}
            className={`min-h-[44px] rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
              tripType === 'two-way'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Round trip
          </button>
        </div>

        <label className="min-h-[44px] flex items-center gap-2.5 px-1 text-[13px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={hasDestinationCharging}
            onChange={(e) => setHasDestinationCharging(e.target.checked)}
            className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
          />
          <span>Charging available at destination</span>
        </label>

        {/* Primary Button: Plan trip */}
        <button
          type="submit"
          id="plan-trip-submit-button"
          disabled={loading}
          className="w-full min-h-[48px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold text-[15px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          {loading ? (
            <>
              <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
              <span>Planning trip...</span>
            </>
          ) : (
            <span>Plan trip</span>
          )}
        </button>

        {/* Recent trips chips (last 3 trips) */}
        {recentTrips.length > 0 && (
          <div className="pt-1 space-y-1.5">
            <span className="text-[12px] text-slate-500 dark:text-slate-400 block">
              Recent
            </span>
            <div className="flex flex-wrap gap-2">
              {recentTrips.slice(0, 3).map((trip, idx) => (
                <button
                  key={`${trip.origin}-${trip.destination}-${idx}`}
                  type="button"
                  onClick={() => onSelectRecentTrip(trip)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111a2e] hover:border-cyan-500 text-[13px] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer text-left"
                >
                  {formatShortPlaceName(trip.origin)} → {formatShortPlaceName(trip.destination)}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
