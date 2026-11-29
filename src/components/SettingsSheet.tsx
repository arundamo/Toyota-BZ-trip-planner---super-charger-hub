import React from 'react';
import {
  X,
  Car,
  Sliders,
  Sun,
  Moon,
  Monitor,
  BookOpen,
  ThermometerSnowflake,
  RotateCcw,
  Minus,
  Plus,
  Home
} from 'lucide-react';
import { VehicleSpecs, DistanceUnit, WeatherAdjustmentConfig, SavedHomeLocation } from '../types';
import { getEffectiveVehicleRange, getWeatherAdjustmentDetails } from '../data/toyotaModels';
import { formatRange } from '../utils/unitConverter';
import LocationInput from './LocationInput';

interface SettingsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  specs: VehicleSpecs;
  onOpenVehicleModal: (initialTab?: 'catalog' | 'customizer') => void;
  distanceUnit: DistanceUnit;
  onToggleUnit: (unit: DistanceUnit) => void;
  themeMode: 'light' | 'dark' | 'system';
  onSetTheme: (mode: 'light' | 'dark' | 'system') => void;
  weatherAdjustment: WeatherAdjustmentConfig;
  onSetWeatherAdjustment: (config: WeatherAdjustmentConfig) => void;
  canChargeAtHome: boolean;
  onSetCanChargeAtHome: (val: boolean) => void;
  savedHome: SavedHomeLocation | null;
  onSetSavedHome: (home: SavedHomeLocation | null) => void;
  filterPnC: boolean;
  setFilterPnC: (val: boolean) => void;
  filterNacsOnly: boolean;
  setFilterNacsOnly: (val: boolean) => void;
  minPowerKw: number;
  setMinPowerKw: (val: number) => void;
  onResetFilters: () => void;
  onOpenUserGuide: () => void;
}

export default function SettingsSheet({
  isOpen,
  onClose,
  specs,
  onOpenVehicleModal,
  distanceUnit,
  onToggleUnit,
  themeMode,
  onSetTheme,
  weatherAdjustment,
  onSetWeatherAdjustment,
  canChargeAtHome,
  onSetCanChargeAtHome,
  savedHome,
  onSetSavedHome,
  filterPnC,
  setFilterPnC,
  filterNacsOnly,
  setFilterNacsOnly,
  minPowerKw,
  setMinPowerKw,
  onResetFilters,
  onOpenUserGuide
}: SettingsSheetProps) {
  if (!isOpen) return null;

  const effectiveData = getEffectiveVehicleRange(specs, weatherAdjustment);
  const weatherDetails = getWeatherAdjustmentDetails(weatherAdjustment, specs.weatherCondition);
  const hasActiveFilters = filterPnC || filterNacsOnly || minPowerKw > 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="w-full sm:max-w-lg bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-t-xl sm:rounded-xl max-h-[90vh] flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 className="text-[18px] font-semibold text-slate-900 dark:text-slate-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sheet Body */}
        <div className="flex-1 overflow-y-auto px-4 divide-y divide-slate-200 dark:divide-slate-800">
          {/* 1. Car model & specs */}
          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
                  <Car className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                    Toyota {specs.model} ({specs.year})
                  </div>
                  <div className="text-[13px] text-slate-500 dark:text-slate-400 truncate">
                    {specs.trim}
                    {specs.isCustom ? ' · Custom' : ''}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenVehicleModal('catalog')}
                className="min-h-[44px] px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[14px] flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sliders className="w-4 h-4" />
                <span>Switch</span>
              </button>
            </div>

            {/* Specs summary */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
                <div className="text-[12px] text-slate-500 dark:text-slate-400">Battery</div>
                <div className="text-[15px] font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {specs.batteryCapacityKwh} kWh
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
                <div className="text-[12px] text-slate-500 dark:text-slate-400">Peak DC</div>
                <div className="text-[15px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {specs.maxChargeRateKw} kW
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
                <div className="text-[12px] text-slate-500 dark:text-slate-400">EPA range</div>
                <div className="text-[15px] font-semibold tabular-nums text-cyan-700 dark:text-cyan-400 mt-0.5">
                  {formatRange(specs.estimatedRangeMiles, distanceUnit)}
                </div>
              </div>
              <div className="bg-slate-50 dark:bg-[#111a2e] rounded-xl p-3">
                <div className="text-[12px] text-slate-500 dark:text-slate-400">Drivetrain</div>
                <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {specs.drivetrain}
                </div>
              </div>
            </div>

            {effectiveData.consumptionPenaltyPercent > 0 && (
              <div className="flex items-center justify-between gap-2 text-[13px] text-amber-700 dark:text-amber-300 bg-amber-500/10 rounded-xl px-3 py-2.5">
                <span className="flex items-center gap-2 min-w-0">
                  <ThermometerSnowflake className="w-4 h-4 shrink-0" />
                  <span className="truncate">{effectiveData.explanation}</span>
                </span>
                <span className="font-semibold tabular-nums shrink-0">
                  {formatRange(effectiveData.effectiveRangeMiles, distanceUnit)}
                </span>
              </div>
            )}

            {/* Plug & Charge / protocol row */}
            <div className="flex items-center justify-between gap-3 pt-1">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                  Plug and Charge & protocol
                </div>
                <div className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {specs.nacsNative
                    ? 'Native NACS inlet with ISO 15118 Autocharge'
                    : 'CCS1 inlet using approved NACS adapter'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenVehicleModal('customizer')}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-[14px] font-semibold shrink-0 transition-colors cursor-pointer"
              >
                Configure
              </button>
            </div>
          </div>

          {/* 2. Weather adjustment */}
          <div className="py-4 space-y-2.5">
            <div>
              <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                Weather adjustment
              </div>
              <div className="text-[13px] text-slate-500 dark:text-slate-400">
                {weatherDetails.explanation}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSetWeatherAdjustment({ ...weatherAdjustment, mode: 'off' })}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                  weatherAdjustment.mode === 'off'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => onSetWeatherAdjustment({ ...weatherAdjustment, mode: 'auto' })}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                  weatherAdjustment.mode === 'auto'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => onSetWeatherAdjustment({ ...weatherAdjustment, mode: 'custom' })}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                  weatherAdjustment.mode === 'custom'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Custom
              </button>
            </div>

            {weatherAdjustment.mode === 'custom' && (
              <div className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#111a2e] rounded-xl px-3 py-2">
                <span className="text-[13px] text-slate-600 dark:text-slate-300">
                  Extra consumption
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSetWeatherAdjustment({
                        mode: 'custom',
                        customPercent: Math.max(0, weatherAdjustment.customPercent - 5)
                      })
                    }
                    disabled={weatherAdjustment.customPercent <= 0}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    aria-label="Decrease extra consumption by 5%"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="min-w-[52px] text-center text-[15px] font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    +{weatherAdjustment.customPercent}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onSetWeatherAdjustment({
                        mode: 'custom',
                        customPercent: Math.min(60, weatherAdjustment.customPercent + 5)
                      })
                    }
                    disabled={weatherAdjustment.customPercent >= 60}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    aria-label="Increase extra consumption by 5%"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 3. Home charging */}
          <div className="py-4 space-y-3">
            <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                  I can charge at home
                </div>
                <div className="text-[13px] text-slate-500 dark:text-slate-400">
                  Use a minimum safety level (15% default) when ending at home
                </div>
              </div>
              <input
                type="checkbox"
                checked={canChargeAtHome}
                onChange={(e) => onSetCanChargeAtHome(e.target.checked)}
                className="w-5 h-5 accent-cyan-500 rounded cursor-pointer shrink-0"
              />
            </label>

            {canChargeAtHome && (
              <div className="space-y-1.5">
                <LocationInput
                  id="saved-home-input"
                  label="Saved home (for one-way trips)"
                  icon={<Home className="h-4 w-4" />}
                  placeholder="Optional home city or address"
                  value={savedHome?.name || ''}
                  onChange={(val, coords) => {
                    if (!val.trim()) {
                      onSetSavedHome(null);
                    } else {
                      onSetSavedHome({ name: val, coords: coords ?? null });
                    }
                  }}
                  onSelectLocation={(val, coords) => {
                    onSetSavedHome({ name: val, coords });
                  }}
                  enableCurrentLocation={true}
                />
              </div>
            )}
          </div>

          {/* 4. Units */}
          <div className="py-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                Distance units
              </div>
              <div className="text-[13px] text-slate-500 dark:text-slate-400">
                Applied across routes and telemetry
              </div>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onToggleUnit('km')}
                className={`min-h-[40px] px-4 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                  distanceUnit === 'km'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                km
              </button>
              <button
                type="button"
                onClick={() => onToggleUnit('miles')}
                className={`min-h-[40px] px-4 rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                  distanceUnit === 'miles'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                miles
              </button>
            </div>
          </div>

          {/* 3. Theme */}
          <div className="py-4 space-y-2.5">
            <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
              Theme
            </div>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSetTheme('light')}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  themeMode === 'light'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => onSetTheme('dark')}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  themeMode === 'dark'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>Dark</span>
              </button>
              <button
                type="button"
                onClick={() => onSetTheme('system')}
                className={`min-h-[44px] px-3 rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  themeMode === 'system'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Monitor className="w-4 h-4" />
                <span>System</span>
              </button>
            </div>
          </div>

          {/* 4. Advanced corridor filters */}
          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                Corridor filters
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="min-h-[44px] px-2 text-[13px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-[14px] text-slate-900 dark:text-slate-100">
                  Plug and Charge only
                </div>
                <div className="text-[12px] text-slate-500 dark:text-slate-400">
                  ISO 15118 automatic authorization
                </div>
              </div>
              <input
                type="checkbox"
                checked={filterPnC}
                onChange={(e) => setFilterPnC(e.target.checked)}
                className="w-5 h-5 accent-cyan-500 rounded cursor-pointer"
              />
            </label>

            <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-[14px] text-slate-900 dark:text-slate-100">
                  NACS native only
                </div>
                <div className="text-[12px] text-slate-500 dark:text-slate-400">
                  Skip Magic Dock stations
                </div>
              </div>
              <input
                type="checkbox"
                checked={filterNacsOnly}
                onChange={(e) => setFilterNacsOnly(e.target.checked)}
                className="w-5 h-5 accent-cyan-500 rounded cursor-pointer"
              />
            </label>

            <div className="pt-1">
              <label
                htmlFor="settings-min-power"
                className="block text-[12px] text-slate-500 dark:text-slate-400 mb-1.5"
              >
                Minimum charge speed
              </label>
              <select
                id="settings-min-power"
                value={minPowerKw}
                onChange={(e) => setMinPowerKw(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#111a2e] border border-slate-200 dark:border-slate-800 text-[14px] text-slate-900 dark:text-slate-100 outline-none focus:border-cyan-500 cursor-pointer"
              >
                <option value={100}>100 kW+</option>
                <option value={150}>150 kW+</option>
                <option value={250}>250 kW+</option>
              </select>
            </div>
          </div>

          {/* 5. User Guide link */}
          <div className="py-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenUserGuide();
              }}
              className="w-full min-h-[44px] flex items-center justify-between text-[14px] font-semibold text-slate-700 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>Charging & route planner guide</span>
              </span>
              <span className="text-[13px] text-slate-500 dark:text-slate-400 font-normal">
                Open
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
