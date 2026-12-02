export interface LatLng {
  lat: number;
  lng: number;
}

export interface ChargingStation {
  id: string;
  name: string;
  address: string;
  position: LatLng;
  speedKw: number;
  chargerType: 'V3 Supercharger' | 'V4 Supercharger';
  plugAndCharge: boolean;
  connectorType: 'NACS' | 'CCS (Magic Dock)';
  /** Number of DC fast ports at the site (from NREL). Not live availability. */
  totalStalls: number;
  detourTimeMinutes: number;
  /** Road miles from the start of the route (set when a real route was used). */
  distanceAlongRouteMiles?: number;
  /** Straight-line miles from the route to the station. */
  offRouteMiles?: number;
  /** Pricing text as published by the network via NREL, if any. */
  pricingText?: string | null;
  /** City of the site, from NREL. */
  city?: string | null;
  /** Opening hours as published via NREL, if any. */
  hours?: string | null;
  /** Where this station record came from. */
  source: 'nrel';
  /**
   * Whether NREL says non-Tesla cars can charge here.
   * 'open' = "NACS partner enabled" / "Open to all vehicles" / has a Magic Dock (CCS) connector.
   * 'unknown' = NREL gives no note either way (driver should check the Tesla app).
   * Sites marked "Open to Teslas only" are dropped before they reach the planner.
   */
  nonTeslaAccess?: 'open' | 'unknown';
}

export interface RouteInfo {
  distanceMiles: number;
  durationMinutes: number;
  originName: string;
  destinationName: string;
  polyline: string;
  originCoords: LatLng;
  destCoords: LatLng;
}

export interface PredefinedRoute {
  id: string;
  name: string;
  origin: string;
  destination: string;
  originCoords: LatLng;
  destCoords: LatLng;
  description: string;
}

export interface ChargeSession {
  state: 'idle' | 'connecting' | 'authorizing' | 'charging' | 'completed' | 'error';
  currentSoc: number;
  targetSoc: number;
  powerKw: number;
  energyDelivered: number;
  totalCost: number;
  elapsedSeconds: number;
  errorMessage?: string;
}

export interface VehicleSpecs {
  id: string;
  brand: string;
  model: string;
  trim: string;
  year: number;
  drivetrain: 'FWD' | 'AWD' | 'RWD';
  batteryCapacityKwh: number;
  usableCapacityKwh?: number;
  maxChargeRateKw: number;
  nacsNative: boolean;
  plugAndChargeSupported: boolean;
  estimatedRangeMiles: number;
  epaRangeKm?: number;
  horsepowerHp?: number;
  consumptionWhPerMile?: number;
  portTypeDescription?: string;
  notes?: string;
  isCustom?: boolean;
  // Environmental & Load modifiers
  weatherCondition?: 'optimal' | 'cold' | 'freezing' | 'hot';
  cargoLoad?: 'light' | 'normal' | 'heavy' | 'roof_box';
}

export type DistanceUnit = 'miles' | 'km';

export type WeatherAdjustmentMode = 'off' | 'auto' | 'custom';

export interface WeatherAdjustmentConfig {
  mode: WeatherAdjustmentMode;
  customPercent: number;
}

export interface SavedHomeLocation {
  name: string;
  coords: LatLng | null;
}

export type RecentDrivingMode = 'city' | 'mixed' | 'highway';

export interface CarRangeEstimateInput {
  rangeValue: number | null;
  unit: DistanceUnit;
  drivingMode: RecentDrivingMode;
}


