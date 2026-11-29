import { VehicleSpecs, WeatherAdjustmentConfig, WeatherAdjustmentMode } from '../types';

export const TOYOTA_BZ_CATALOG: VehicleSpecs[] = [
  // 1. 2026 Toyota bZ (North American Lineup - "4X" dropped from 2026 model year)
  {
    id: 'bz-2026-xle-plus-fwd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'XLE Plus FWD Long Range (2026 NACS)',
    year: 2026,
    drivetrain: 'FWD',
    batteryCapacityKwh: 74.7,
    usableCapacityKwh: 71.4,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 314,
    epaRangeKm: 505,
    horsepowerHp: 221,
    consumptionWhPerMile: 238,
    portTypeDescription: 'Native NACS (SAE J3400) + ISO 15118 Autocharge',
    notes: 'Toyota dropped "4X" for 2026. Equipped with high-capacity 74.7 kWh pack, achieving up to 314 miles EPA range and factory NACS.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz-2026-limited-fwd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'Limited FWD Long Range (2026 NACS)',
    year: 2026,
    drivetrain: 'FWD',
    batteryCapacityKwh: 74.7,
    usableCapacityKwh: 71.4,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 299,
    epaRangeKm: 481,
    horsepowerHp: 221,
    consumptionWhPerMile: 250,
    portTypeDescription: 'Native NACS (SAE J3400) + 14-inch Multimedia Display',
    notes: '20-inch alloy wheels, ventilated SofTex seats, panoramic fixed-glass roof, digital rearview mirror, and native NACS.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz-2026-xle-awd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'XLE AWD Dual Motor (2026 NACS)',
    year: 2026,
    drivetrain: 'AWD',
    batteryCapacityKwh: 74.7,
    usableCapacityKwh: 71.4,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 288,
    epaRangeKm: 463,
    horsepowerHp: 338,
    consumptionWhPerMile: 259,
    portTypeDescription: 'Native NACS (SAE J3400) + Dual Motor AWD',
    notes: 'Major power upgrade to 338 combined HP (0-60 in 4.9s), X-MODE with Grip Control, and 10-80% DC charge in ~30 mins.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz-2026-limited-awd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'Limited AWD Dual Motor (2026 NACS)',
    year: 2026,
    drivetrain: 'AWD',
    batteryCapacityKwh: 74.7,
    usableCapacityKwh: 71.4,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 278,
    epaRangeKm: 447,
    horsepowerHp: 338,
    consumptionWhPerMile: 269,
    portTypeDescription: 'Native NACS (SAE J3400) + Dual Motor AWD',
    notes: 'Flagship dual-motor luxury trim with 338 HP, JBL premium sound, front radiant heat, and factory native NACS port.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz-2026-woodland-awd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'Woodland Edition AWD (2026 NACS)',
    year: 2026,
    drivetrain: 'AWD',
    batteryCapacityKwh: 74.7,
    usableCapacityKwh: 71.4,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 281,
    epaRangeKm: 452,
    horsepowerHp: 375,
    consumptionWhPerMile: 266,
    portTypeDescription: 'Native NACS (SAE J3400) + High Ground Clearance (8.4 in)',
    notes: 'All-new extended-length adventure trim (+6 in length, 74.3 cu ft max cargo), 375 HP (0-60 in 4.4s), and 3,500 lbs towing capacity.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz-2026-xle-std-fwd',
    brand: 'Toyota',
    model: 'bZ',
    trim: 'XLE FWD Standard Range (2026 NACS)',
    year: 2026,
    drivetrain: 'FWD',
    batteryCapacityKwh: 57.7,
    usableCapacityKwh: 54.0,
    maxChargeRateKw: 150,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 236,
    epaRangeKm: 380,
    horsepowerHp: 201,
    consumptionWhPerMile: 244,
    portTypeDescription: 'Native NACS (SAE J3400) + 11 kW AC Onboard Charger',
    notes: 'Standard 57.7 kWh battery configuration with native NACS port, dual wireless chargers, and hands-free power liftgate.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },

  // 2. 2023–2025 Toyota bZ4X (Legacy Model with CCS1 Port / Approved NACS Adapter)
  {
    id: 'bz4x-2024-fwd',
    brand: 'Toyota',
    model: 'bZ4X',
    trim: 'XLE / Limited FWD (2023–2025 Legacy CCS1)',
    year: 2024,
    drivetrain: 'FWD',
    batteryCapacityKwh: 71.4,
    usableCapacityKwh: 64.0,
    maxChargeRateKw: 150,
    nacsNative: false,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 252,
    epaRangeKm: 406,
    horsepowerHp: 201,
    consumptionWhPerMile: 283,
    portTypeDescription: 'CCS Combo 1 (Uses Toyota Approved NACS Adapter)',
    notes: 'Pre-2026 model retaining original "bZ4X" designation. Accesses Superchargers via official NACS-to-CCS1 adapter.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz4x-2024-awd',
    brand: 'Toyota',
    model: 'bZ4X',
    trim: 'XLE / Limited AWD (2023–2025 Legacy CCS1)',
    year: 2024,
    drivetrain: 'AWD',
    batteryCapacityKwh: 72.8,
    usableCapacityKwh: 65.5,
    maxChargeRateKw: 100,
    nacsNative: false,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 228,
    epaRangeKm: 367,
    horsepowerHp: 214,
    consumptionWhPerMile: 319,
    portTypeDescription: 'CCS Combo 1 (Uses Toyota Approved NACS Adapter)',
    notes: 'Legacy AWD CATL cell architecture (214 HP / 100 kW DC rate). Accesses Superchargers via approved NACS adapter.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },

  // 3. Other Toyota Beyond Zero Family Models
  {
    id: 'bz3-2026-sedan',
    brand: 'Toyota',
    model: 'bZ3 Sedan',
    trim: 'Long Range Pro Fastback Sedan',
    year: 2026,
    drivetrain: 'RWD',
    batteryCapacityKwh: 65.3,
    usableCapacityKwh: 61.0,
    maxChargeRateKw: 135,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 310,
    epaRangeKm: 499,
    horsepowerHp: 241,
    consumptionWhPerMile: 210,
    portTypeDescription: 'Native NACS / Ultra-Low Drag (Cd 0.218)',
    notes: 'High-efficiency fastback electric sedan featuring LFP Blade battery technology and sleek aerodynamics.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  },
  {
    id: 'bz5x-2026-awd',
    brand: 'Toyota',
    model: 'bZ Large SUV (bZ5X)',
    trim: '3-Row Family AWD (2026 NACS)',
    year: 2026,
    drivetrain: 'AWD',
    batteryCapacityKwh: 91.2,
    usableCapacityKwh: 85.0,
    maxChargeRateKw: 175,
    nacsNative: true,
    plugAndChargeSupported: true,
    estimatedRangeMiles: 305,
    epaRangeKm: 491,
    horsepowerHp: 335,
    consumptionWhPerMile: 299,
    portTypeDescription: 'Native NACS + High-Capacity 91.2 kWh Pack',
    notes: 'Flagship 3-row family electric SUV assembled in Georgetown, Kentucky with high-voltage fast charging.',
    weatherCondition: 'optimal',
    cargoLoad: 'normal'
  }
];

export const DEFAULT_BZ_MODEL: VehicleSpecs = TOYOTA_BZ_CATALOG[0];

export const DEFAULT_WEATHER_ADJUSTMENT: WeatherAdjustmentConfig = {
  mode: 'auto',
  customPercent: 20
};

export function isWinterSeasonMonth(date: Date = new Date()): boolean {
  const month = date.getMonth(); // 0=Jan..11=Dec; Nov=10, Dec=11, Jan=0, Feb=1, Mar=2
  return month >= 10 || month <= 2;
}

export function getWeatherAdjustmentDetails(
  weatherAdjustment?: WeatherAdjustmentConfig,
  legacyWeatherCondition?: VehicleSpecs['weatherCondition'],
  date: Date = new Date()
): {
  mode: WeatherAdjustmentMode;
  consumptionIncreasePercent: number;
  isActive: boolean;
  isWinterLabel: boolean;
  explanation: string;
} {
  if (weatherAdjustment) {
    if (weatherAdjustment.mode === 'off') {
      return {
        mode: 'off',
        consumptionIncreasePercent: 0,
        isActive: false,
        isWinterLabel: false,
        explanation: 'Weather adjustment off'
      };
    }

    if (weatherAdjustment.mode === 'custom') {
      const pct = Math.max(0, Math.min(60, Math.round(weatherAdjustment.customPercent || 0)));
      return {
        mode: 'custom',
        consumptionIncreasePercent: pct,
        isActive: pct > 0,
        isWinterLabel: pct > 0,
        explanation: pct > 0 ? `Custom winter/weather (+${pct}% consumption)` : 'Custom (0% adjustment)'
      };
    }

    // 'auto' mode: +20% consumption Nov-Mar
    const winterNow = isWinterSeasonMonth(date);
    const pct = winterNow ? 20 : 0;
    return {
      mode: 'auto',
      consumptionIncreasePercent: pct,
      isActive: winterNow,
      isWinterLabel: winterNow,
      explanation: winterNow
        ? 'Auto winter (+20% consumption, Nov–Mar)'
        : 'Auto seasonal (0% Apr–Oct)'
    };
  }

  // Fallback for legacy callers without explicit WeatherAdjustmentConfig
  if (legacyWeatherCondition === 'cold') {
    return {
      mode: 'custom',
      consumptionIncreasePercent: 18,
      isActive: true,
      isWinterLabel: true,
      explanation: 'Cold weather (+18% consumption)'
    };
  }
  if (legacyWeatherCondition === 'freezing') {
    return {
      mode: 'custom',
      consumptionIncreasePercent: 35,
      isActive: true,
      isWinterLabel: true,
      explanation: 'Freezing winter (+35% consumption)'
    };
  }
  if (legacyWeatherCondition === 'hot') {
    return {
      mode: 'custom',
      consumptionIncreasePercent: 8,
      isActive: true,
      isWinterLabel: false,
      explanation: 'High heat A/C (+8% consumption)'
    };
  }

  return {
    mode: 'off',
    consumptionIncreasePercent: 0,
    isActive: false,
    isWinterLabel: false,
    explanation: 'Optimal conditions'
  };
}

/**
 * Calculates effective range factoring in weather consumption adjustment and cargo load.
 */
export function getEffectiveVehicleRange(
  specs: VehicleSpecs,
  weatherAdjustment?: WeatherAdjustmentConfig,
  date: Date = new Date()
): {
  effectiveRangeMiles: number;
  consumptionPenaltyPercent: number;
  consumptionMultiplier: number;
  isWinterActive: boolean;
  explanation: string;
} {
  const weather = getWeatherAdjustmentDetails(weatherAdjustment, specs.weatherCondition, date);
  const reasons: string[] = [];

  if (weather.isActive && weather.consumptionIncreasePercent > 0) {
    reasons.push(weather.explanation);
  }

  // Cargo / Aerodynamic load modifiers
  let cargoPenaltyPercent = 0;
  if (specs.cargoLoad === 'heavy') {
    cargoPenaltyPercent += 6;
    reasons.push('Heavy cargo (-6% range)');
  } else if (specs.cargoLoad === 'roof_box') {
    cargoPenaltyPercent += 18;
    reasons.push('Roof cargo box (-18% range)');
  }

  const weatherMultiplier = 1 + weather.consumptionIncreasePercent / 100;
  const cargoFactor = 1 - cargoPenaltyPercent / 100;
  const effectiveRangeMiles = Math.max(
    80,
    Math.round((specs.estimatedRangeMiles / weatherMultiplier) * cargoFactor)
  );
  const totalConsumptionMultiplier =
    effectiveRangeMiles > 0 ? specs.estimatedRangeMiles / effectiveRangeMiles : weatherMultiplier;
  const consumptionPenaltyPercent = Math.round((totalConsumptionMultiplier - 1) * 100);
  const explanation = reasons.length > 0 ? reasons.join(' · ') : 'Optimal conditions';

  return {
    effectiveRangeMiles,
    consumptionPenaltyPercent,
    consumptionMultiplier: totalConsumptionMultiplier,
    isWinterActive: weather.isWinterLabel,
    explanation
  };
}

