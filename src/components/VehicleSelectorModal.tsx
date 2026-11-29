import React, { useState } from 'react';
import {
  Car,
  Sliders,
  RotateCcw,
  Check,
  ThermometerSnowflake,
  X
} from 'lucide-react';
import { VehicleSpecs, DistanceUnit } from '../types';
import { TOYOTA_BZ_CATALOG, getEffectiveVehicleRange } from '../data/toyotaModels';
import { formatRange } from '../utils/unitConverter';

interface VehicleSelectorModalProps {
  currentSpecs: VehicleSpecs;
  unit?: DistanceUnit;
  initialTab?: 'catalog' | 'customizer';
  onSelectVehicle: (specs: VehicleSpecs) => void;
  onClose: () => void;
}

export const VehicleSelectorModal: React.FC<VehicleSelectorModalProps> = ({
  currentSpecs,
  unit = 'km' as DistanceUnit,
  initialTab = 'catalog',
  onSelectVehicle,
  onClose
}) => {
  const [selectedId, setSelectedId] = useState<string>(currentSpecs.id || TOYOTA_BZ_CATALOG[0].id);
  const [activeTab, setActiveTab] = useState<'catalog' | 'customizer'>(initialTab);

  const [customSpecs, setCustomSpecs] = useState<VehicleSpecs>({
    ...currentSpecs,
    weatherCondition: currentSpecs.weatherCondition || 'optimal',
    cargoLoad: currentSpecs.cargoLoad || 'normal'
  });

  const selectedCatalogModel = TOYOTA_BZ_CATALOG.find(m => m.id === selectedId) || TOYOTA_BZ_CATALOG[0];
  const effectiveData = getEffectiveVehicleRange(customSpecs);

  const handleSelectCatalogItem = (model: VehicleSpecs) => {
    setSelectedId(model.id);
    setCustomSpecs({
      ...model,
      weatherCondition: customSpecs.weatherCondition || 'optimal',
      cargoLoad: customSpecs.cargoLoad || 'normal'
    });
  };

  const handleApplyPreset = (model: VehicleSpecs) => {
    onSelectVehicle({
      ...model,
      weatherCondition: customSpecs.weatherCondition || 'optimal',
      cargoLoad: customSpecs.cargoLoad || 'normal'
    });
    onClose();
  };

  const handleApplyCustom = () => {
    onSelectVehicle({
      ...customSpecs,
      isCustom: true
    });
    onClose();
  };

  const handleResetToCatalog = () => {
    const fresh = TOYOTA_BZ_CATALOG.find(m => m.id === selectedId) || TOYOTA_BZ_CATALOG[0];
    setCustomSpecs({
      ...fresh,
      weatherCondition: 'optimal',
      cargoLoad: 'normal'
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Vehicle selector"
    >
      <div
        className="bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-t-xl sm:rounded-xl w-full sm:max-w-2xl max-h-[92vh] flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Car className="w-5 h-5 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <h3 className="text-[18px] font-semibold truncate">
              Choose vehicle
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            aria-label="Close vehicle selector"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode tabs */}
        <div className="px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-[#111a2e] p-1 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('catalog')}
              className={`min-h-[44px] rounded-lg text-[14px] font-semibold transition-colors cursor-pointer ${
                activeTab === 'catalog'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Models ({TOYOTA_BZ_CATALOG.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('customizer')}
              className={`min-h-[44px] rounded-lg text-[14px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'customizer'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Customize</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {activeTab === 'catalog' ? (
            <div className="space-y-3">
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {TOYOTA_BZ_CATALOG.map((model) => {
                  const isSelected = selectedId === model.id;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => handleSelectCatalogItem(model)}
                      className={`w-full min-h-[44px] p-3.5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-cyan-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-[#111a2e]'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
                            Toyota {model.model} ({model.year})
                          </span>
                          <span className="text-[13px] text-slate-600 dark:text-slate-400">
                            {model.trim}
                          </span>
                        </div>
                        <div className="text-[13px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="text-cyan-700 dark:text-cyan-400 font-semibold">
                            {formatRange(model.estimatedRangeMiles, unit)}
                          </span>
                          {' · '}
                          <span>{model.batteryCapacityKwh} kWh</span>
                          {' · '}
                          <span>{model.maxChargeRateKw} kW</span>
                          {' · '}
                          <span>{model.drivetrain}</span>
                          {' · '}
                          <span className={model.nacsNative ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                            {model.nacsNative ? 'NACS' : 'CCS1 + adapter'}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`w-5 h-5 mt-0.5 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-cyan-500 border-cyan-500 text-slate-950'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleApplyPreset(selectedCatalogModel)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[15px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Use Toyota {selectedCatalogModel.model}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomSpecs({ ...selectedCatalogModel });
                    setActiveTab('customizer');
                  }}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 font-semibold text-[14px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sliders className="w-4 h-4" />
                  <span>Customize</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13px] text-slate-500 dark:text-slate-400 mb-1">
                    Trim label
                  </label>
                  <input
                    type="text"
                    value={customSpecs.trim}
                    onChange={(e) => setCustomSpecs({ ...customSpecs, trim: e.target.value })}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-[#111a2e] border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-[15px] text-slate-900 dark:text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-[13px] text-slate-500 dark:text-slate-400 mb-1">
                    Drivetrain
                  </label>
                  <select
                    value={customSpecs.drivetrain}
                    onChange={(e) => setCustomSpecs({ ...customSpecs, drivetrain: e.target.value as VehicleSpecs['drivetrain'] })}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-[#111a2e] border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-[15px] text-slate-900 dark:text-slate-100 outline-none focus:border-cyan-500 cursor-pointer"
                  >
                    <option value="FWD">FWD</option>
                    <option value="AWD">AWD</option>
                    <option value="RWD">RWD</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-[13px] mb-1">
                    <span className="text-slate-500 dark:text-slate-400">Base EPA range</span>
                    <span className="font-semibold tabular-nums text-cyan-700 dark:text-cyan-400">
                      {formatRange(customSpecs.estimatedRangeMiles, unit)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={400}
                    step={1}
                    value={customSpecs.estimatedRangeMiles}
                    onChange={(e) => setCustomSpecs({ ...customSpecs, estimatedRangeMiles: parseInt(e.target.value, 10) || 250 })}
                    className="w-full accent-cyan-500 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[13px] mb-1">
                    <span className="text-slate-500 dark:text-slate-400">Battery capacity</span>
                    <span className="font-semibold tabular-nums">
                      {customSpecs.batteryCapacityKwh} kWh
                    </span>
                  </div>
                  <input
                    type="range"
                    min={45}
                    max={110}
                    step={0.5}
                    value={customSpecs.batteryCapacityKwh}
                    onChange={(e) => setCustomSpecs({ ...customSpecs, batteryCapacityKwh: parseFloat(e.target.value) || 72.8 })}
                    className="w-full accent-cyan-500 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[13px] mb-1">
                    <span className="text-slate-500 dark:text-slate-400">Peak DC speed</span>
                    <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {customSpecs.maxChargeRateKw} kW
                    </span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={250}
                    step={5}
                    value={customSpecs.maxChargeRateKw}
                    onChange={(e) => setCustomSpecs({ ...customSpecs, maxChargeRateKw: parseInt(e.target.value, 10) || 150 })}
                    className="w-full accent-cyan-500 h-2 bg-slate-200 dark:bg-slate-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <label className="block text-[13px] text-slate-500 dark:text-slate-400 mb-1">
                    Charging port
                  </label>
                  <select
                    value={customSpecs.nacsNative ? 'nacs' : 'ccs1'}
                    onChange={(e) => setCustomSpecs({
                      ...customSpecs,
                      nacsNative: e.target.value === 'nacs',
                      portTypeDescription: e.target.value === 'nacs' ? 'Native NACS (SAE J3400)' : 'CCS Combo 1 (Uses NACS Adapter)'
                    })}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-[#111a2e] border border-slate-200 dark:border-slate-800 rounded-xl px-3 text-[14px] text-slate-900 dark:text-slate-100 outline-none focus:border-cyan-500 cursor-pointer"
                  >
                    <option value="nacs">Native NACS (Plug and Charge)</option>
                    <option value="ccs1">CCS1 with NACS adapter</option>
                  </select>
                </div>
              </div>

              {/* Weather & Cargo */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold flex items-center gap-1.5">
                    <ThermometerSnowflake className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    <span>Weather & load adjustments</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    Effective: {formatRange(effectiveData.effectiveRangeMiles, unit)}
                  </span>
                </div>

                <div className="space-y-2">
                  <span className="text-[12px] text-slate-500 dark:text-slate-400 block">Temperature</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'optimal', label: 'Mild (21°C)', penalty: '0%' },
                      { id: 'hot', label: 'Hot (>35°C)', penalty: '-8%' },
                      { id: 'cold', label: 'Cold (0°C)', penalty: '-15%' },
                      { id: 'freezing', label: 'Freezing (-18°C)', penalty: '-28%' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCustomSpecs({ ...customSpecs, weatherCondition: item.id as VehicleSpecs['weatherCondition'] })}
                        className={`min-h-[44px] px-2.5 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                          customSpecs.weatherCondition === item.id
                            ? 'bg-cyan-500/15 border-cyan-500 text-slate-900 dark:text-slate-100'
                            : 'bg-slate-50 dark:bg-[#111a2e] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{item.label}</div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">{item.penalty}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[12px] text-slate-500 dark:text-slate-400 block">Cargo load</span>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'normal', label: 'Normal', penalty: '0%' },
                      { id: 'heavy', label: 'Full load', penalty: '-6%' },
                      { id: 'roof_box', label: 'Roof box', penalty: '-18%' }
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCustomSpecs({ ...customSpecs, cargoLoad: item.id as VehicleSpecs['cargoLoad'] })}
                        className={`min-h-[44px] px-2.5 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                          customSpecs.cargoLoad === item.id
                            ? 'bg-cyan-500/15 border-cyan-500 text-slate-900 dark:text-slate-100'
                            : 'bg-slate-50 dark:bg-[#111a2e] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <div className="text-[13px] font-semibold">{item.label}</div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400">{item.penalty}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={handleResetToCatalog}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={handleApplyCustom}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-[15px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Apply vehicle settings</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VehicleSelectorModal;
