import React, { useState, useEffect, useRef } from "react";
import { Settings, AlertCircle, ArrowLeft } from "lucide-react";
import {
  ChargingStation,
  LatLng,
  VehicleSpecs,
  DistanceUnit,
  WeatherAdjustmentConfig,
  SavedHomeLocation,
  RecentDrivingMode,
  CarRangeEstimateInput
} from "./types";
import { calculateRouteChargeTelemetry, getDistanceMiles, TripType, RouteGeometryInput } from "./utils/routeCalculator";
import {
  DEFAULT_BZ_MODEL,
  DEFAULT_WEATHER_ADJUSTMENT,
  getEffectiveConsumptionAndRange
} from "./data/toyotaModels";
import UserGuide from "./components/UserGuide";
import VehicleSelectorModal from "./components/VehicleSelectorModal";
import TripPlannerForm, { RecentTrip } from "./components/TripPlannerForm";
import ItineraryResults from "./components/ItineraryResults";
import SettingsSheet from "./components/SettingsSheet";
import { detectCanadaUsBorderCrossings } from "./utils/borderUtils";
import { buildFallbackChargingTips } from "./utils/chargingTips";
import { formatShortPlaceName } from "./utils/placeName";
import { isPlanStale, PlannedTrip } from "./utils/planState";
import { KM_PER_MILE } from "./utils/unitConverter";

const MAJOR_CITIES_COORDS: Record<string, LatLng> = {
  "waterloo, on": { lat: 43.4643, lng: -80.5204 },
  "waterloo": { lat: 43.4643, lng: -80.5204 },
  "guelph, on": { lat: 43.5448, lng: -80.2482 },
  "guelph": { lat: 43.5448, lng: -80.2482 },
  "toronto, on": { lat: 43.6532, lng: -79.3832 },
  "toronto": { lat: 43.6532, lng: -79.3832 },
  "montreal, qc": { lat: 45.5017, lng: -73.5673 },
  "montreal": { lat: 45.5017, lng: -73.5673 },
  "austin, tx": { lat: 30.2672, lng: -97.7431 },
  "austin": { lat: 30.2672, lng: -97.7431 },
  "dallas, tx": { lat: 32.7767, lng: -96.7970 },
  "dallas": { lat: 32.7767, lng: -96.7970 },
  "los angeles, ca": { lat: 34.0522, lng: -118.2437 },
  "los angeles": { lat: 34.0522, lng: -118.2437 },
  "las vegas, nv": { lat: 36.1699, lng: -115.1398 },
  "las vegas": { lat: 36.1699, lng: -115.1398 },
  "new york, ny": { lat: 40.7128, lng: -74.0060 },
  "new york": { lat: 40.7128, lng: -74.0060 },
  "washington, dc": { lat: 38.9072, lng: -77.0369 },
  "washington": { lat: 38.9072, lng: -77.0369 },
  "san francisco, ca": { lat: 37.7749, lng: -122.4194 },
  "san jose, ca": { lat: 37.3382, lng: -121.8863 },
  "seattle, wa": { lat: 47.6062, lng: -122.3321 },
  "portland, or": { lat: 45.5152, lng: -122.6784 },
  "chicago, il": { lat: 41.8781, lng: -87.6298 },
  "detroit, mi": { lat: 42.3314, lng: -83.0458 },
  "buffalo airport": { lat: 42.9405, lng: -78.7322 },
  "buffalo-niagara airport": { lat: 42.9405, lng: -78.7322 },
  "buffalo niagara international airport": { lat: 42.9405, lng: -78.7322 },
  "university of guelph-humber": { lat: 43.7280, lng: -79.6060 }
};

function doesTripEndAtHome(
  tripType: TripType,
  destination: string,
  destCoords: LatLng | null,
  savedHome: SavedHomeLocation | null
): boolean {
  if (tripType === 'two-way') return true;
  if (!savedHome) return false;
  if (destCoords && savedHome.coords) {
    return getDistanceMiles(destCoords, savedHome.coords) <= 3;
  }
  const destShort = formatShortPlaceName(destination).trim().toLowerCase();
  const homeShort = formatShortPlaceName(savedHome.name).trim().toLowerCase();
  return Boolean(destShort && homeShort && destShort === homeShort);
}

function getCoordsForCity(cityName: string): LatLng | null {
  if (!cityName) return null;
  const key = cityName.trim().toLowerCase();
  return MAJOR_CITIES_COORDS[key] || null;
}

function safeReadStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeReadString(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

const CAR_RANGE_STORAGE_KEY = 'toyota_bz_car_range_estimate';
const CAR_RANGE_TTL_MS = 6 * 60 * 60 * 1000;

interface StoredCarRangeEstimate {
  carRangeInput: string;
  unit: DistanceUnit;
  drivingMode: RecentDrivingMode;
  savedAt: number;
}

function loadValidCarRangeFromStorage(currentUnit: DistanceUnit): {
  carRangeInput: string;
  drivingMode: RecentDrivingMode;
  savedAt: number | null;
} {
  try {
    const raw = localStorage.getItem(CAR_RANGE_STORAGE_KEY);
    if (!raw) return { carRangeInput: '', drivingMode: 'mixed', savedAt: null };
    const parsed = JSON.parse(raw) as Partial<StoredCarRangeEstimate>;
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > CAR_RANGE_TTL_MS ||
      typeof parsed.carRangeInput !== 'string' ||
      !parsed.carRangeInput.trim()
    ) {
      localStorage.removeItem(CAR_RANGE_STORAGE_KEY);
      return { carRangeInput: '', drivingMode: 'mixed', savedAt: null };
    }

    let rangeText = parsed.carRangeInput.trim();
    const storedUnit: DistanceUnit = parsed.unit === 'miles' ? 'miles' : 'km';
    if (storedUnit !== currentUnit) {
      const numeric = Number(rangeText);
      if (Number.isFinite(numeric) && numeric > 0) {
        rangeText = String(
          currentUnit === 'miles'
            ? Math.round(numeric / KM_PER_MILE)
            : Math.round(numeric * KM_PER_MILE)
        );
      }
    }

    const mode: RecentDrivingMode =
      parsed.drivingMode === 'city' || parsed.drivingMode === 'highway' || parsed.drivingMode === 'mixed'
        ? parsed.drivingMode
        : 'mixed';

    return { carRangeInput: rangeText, drivingMode: mode, savedAt: parsed.savedAt };
  } catch {
    return { carRangeInput: '', drivingMode: 'mixed', savedAt: null };
  }
}

export function App() {
  const [activePage, setActivePage] = useState<'planner' | 'guide'>('planner');

  // Theme Mode: 'light' | 'dark' | 'system' (default dark navy)
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(() => {
    const saved = safeReadString('toyota_bz_theme_mode', 'dark');
    return (saved === 'light' || saved === 'dark' || saved === 'system') ? saved : 'dark';
  });

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return true;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const resolvedTheme: 'light' | 'dark' =
    themeMode === 'system' ? (systemPrefersDark ? 'dark' : 'light') : themeMode;

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
  }, [resolvedTheme]);

  const handleSetTheme = (mode: 'light' | 'dark' | 'system') => {
    setThemeMode(mode);
    safeWriteStorage('toyota_bz_theme_mode', mode);
  };

  // Settings Sheet & Vehicle Modal
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [vehicleModalTab, setVehicleModalTab] = useState<'catalog' | 'customizer'>('catalog');
  const [isVehicleModalOpen, setIsVehicleModalOpen] = useState(false);

  // Selected Vehicle Specifications (persisted)
  const [selectedVehicleSpecs, setSelectedVehicleSpecs] = useState<VehicleSpecs>(() => {
    return safeReadStorage<VehicleSpecs>('toyota_bz_vehicle_specs', DEFAULT_BZ_MODEL);
  });

  const handleSelectVehicle = (specs: VehicleSpecs) => {
    setSelectedVehicleSpecs(specs);
    safeWriteStorage('toyota_bz_vehicle_specs', JSON.stringify(specs));
  };

  // Weather adjustment: Off | Auto (default, +20% Nov-Mar) | Custom %
  const [weatherAdjustment, setWeatherAdjustment] = useState<WeatherAdjustmentConfig>(() => {
    const saved = safeReadStorage<WeatherAdjustmentConfig>(
      'toyota_bz_weather_adjustment',
      DEFAULT_WEATHER_ADJUSTMENT
    );
    if (saved && (saved.mode === 'off' || saved.mode === 'auto' || saved.mode === 'custom')) {
      return {
        mode: saved.mode,
        customPercent: typeof saved.customPercent === 'number' ? saved.customPercent : 20
      };
    }
    return DEFAULT_WEATHER_ADJUSTMENT;
  });

  const handleSetWeatherAdjustment = (config: WeatherAdjustmentConfig) => {
    setWeatherAdjustment(config);
    safeWriteStorage('toyota_bz_weather_adjustment', JSON.stringify(config));
  };

  // Distance Unit: 'km' | 'miles' (default km)
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>(() => {
    const saved = safeReadString('toyota_bz_distance_unit', 'km');
    return (saved === 'km' || saved === 'miles') ? saved : 'km';
  });

  // Optional Car Range Estimate & Recent Driving (remembered for 6 hours)
  const [initialCarRangeState] = useState(() => loadValidCarRangeFromStorage(distanceUnit));
  const [carRangeInput, setCarRangeInput] = useState<string>(initialCarRangeState.carRangeInput);
  const [recentDriving, setRecentDriving] = useState<RecentDrivingMode>(initialCarRangeState.drivingMode);
  const [carRangeSavedAt, setCarRangeSavedAt] = useState<number | null>(initialCarRangeState.savedAt);

  const persistCarRangeState = (
    nextInput: string,
    nextUnit: DistanceUnit,
    nextDriving: RecentDrivingMode
  ) => {
    if (!nextInput.trim()) {
      safeRemoveStorage(CAR_RANGE_STORAGE_KEY);
      setCarRangeSavedAt(null);
      return;
    }
    const now = Date.now();
    setCarRangeSavedAt(now);
    const payload: StoredCarRangeEstimate = {
      carRangeInput: nextInput,
      unit: nextUnit,
      drivingMode: nextDriving,
      savedAt: now
    };
    safeWriteStorage(CAR_RANGE_STORAGE_KEY, JSON.stringify(payload));
  };

  const handleSetCarRangeInput = (val: string) => {
    setCarRangeInput(val);
    persistCarRangeState(val, distanceUnit, recentDriving);
  };

  const handleSetRecentDriving = (mode: RecentDrivingMode) => {
    setRecentDriving(mode);
    persistCarRangeState(carRangeInput, distanceUnit, mode);
  };

  const handleToggleUnit = (unit: DistanceUnit) => {
    if (unit !== distanceUnit && carRangeInput.trim()) {
      const numeric = Number(carRangeInput.trim());
      if (Number.isFinite(numeric) && numeric > 0) {
        const converted = String(
          unit === 'miles'
            ? Math.round(numeric / KM_PER_MILE)
            : Math.round(numeric * KM_PER_MILE)
        );
        setCarRangeInput(converted);
        persistCarRangeState(converted, unit, recentDriving);
      }
    }
    setDistanceUnit(unit);
    safeWriteStorage('toyota_bz_distance_unit', unit);
  };

  // Recent Trips (last 3, persisted in localStorage)
  const [recentTrips, setRecentTrips] = useState<RecentTrip[]>(() => {
    const saved = safeReadStorage<RecentTrip[]>('toyota_bz_recent_trips', []);
    return Array.isArray(saved) ? saved.slice(0, 3) : [];
  });

  const saveRecentTrip = (trip: RecentTrip) => {
    setRecentTrips(prev => {
      const filtered = prev.filter(
        t =>
          !(
            t.origin.trim().toLowerCase() === trip.origin.trim().toLowerCase() &&
            t.destination.trim().toLowerCase() === trip.destination.trim().toLowerCase()
          )
      );
      const next = [trip, ...filtered].slice(0, 3);
      safeWriteStorage('toyota_bz_recent_trips', JSON.stringify(next));
      return next;
    });
  };

  // Trip Configuration (always auto stops)
  const [tripType, setTripType] = useState<TripType>('one-way');
  const [hasDestinationCharging, setHasDestinationCharging] = useState<boolean>(false);

  // Inputs
  const [originInput, setOriginInput] = useState("Waterloo, ON");
  const [destInput, setDestInput] = useState("Guelph, ON");
  const [originCoords, setOriginCoords] = useState<LatLng | null>({ lat: 43.4643, lng: -80.5204 });
  const [destCoords, setDestCoords] = useState<LatLng | null>({ lat: 43.5448, lng: -80.2482 });
  const [origin, setOrigin] = useState("Waterloo, ON");
  const [destination, setDestination] = useState("Guelph, ON");

  // Home charging setting (default ON) + optional saved home for one-way trips
  const [canChargeAtHome, setCanChargeAtHome] = useState<boolean>(() => {
    const saved = safeReadString('toyota_bz_can_charge_at_home', 'true');
    return saved !== 'false';
  });

  const handleSetCanChargeAtHome = (val: boolean) => {
    setCanChargeAtHome(val);
    safeWriteStorage('toyota_bz_can_charge_at_home', String(val));
  };

  const [savedHome, setSavedHome] = useState<SavedHomeLocation | null>(() => {
    const saved = safeReadStorage<SavedHomeLocation | null>('toyota_bz_saved_home', null);
    return saved && typeof saved.name === 'string' && saved.name.trim() ? saved : null;
  });

  const handleSetSavedHome = (home: SavedHomeLocation | null) => {
    setSavedHome(home);
    safeWriteStorage('toyota_bz_saved_home', JSON.stringify(home));
  };

  // Battery SoC targets (Min. at home / Min. at arrival default to 15%, standard Arrive with / Back home with default to 50%)
  const [startingSoc, setStartingSoc] = useState(80);
  const [arriveWithGoalSoc, setArriveWithGoalSoc] = useState(50);
  const [minAtHomeSoc, setMinAtHomeSoc] = useState(15);
  const [minAtDestSoc, setMinAtDestSoc] = useState(15);

  const formEndsAtHome = doesTripEndAtHome(tripType, destInput, destCoords, savedHome);
  const formHomeChargingActive = canChargeAtHome && formEndsAtHome;
  const formDestSafetyActive = tripType === 'one-way' && hasDestinationCharging && !formHomeChargingActive;
  const activeFormGoalSoc = formHomeChargingActive
    ? minAtHomeSoc
    : formDestSafetyActive
      ? minAtDestSoc
      : arriveWithGoalSoc;

  const setActiveFormGoalSoc = (val: number) => {
    if (formHomeChargingActive) {
      setMinAtHomeSoc(val);
    } else if (formDestSafetyActive) {
      setMinAtDestSoc(val);
    } else {
      setArriveWithGoalSoc(val);
    }
  };

  const plannedEndsAtHome = doesTripEndAtHome(tripType, destination, destCoords, savedHome);
  const plannedHomeChargingActive = canChargeAtHome && plannedEndsAtHome;
  const plannedDestSafetyActive = tripType === 'one-way' && hasDestinationCharging && !plannedHomeChargingActive;
  const activePlannedGoalSoc = plannedHomeChargingActive
    ? minAtHomeSoc
    : plannedDestSafetyActive
      ? minAtDestSoc
      : arriveWithGoalSoc;

  // Advanced Corridor Filters (managed in Settings sheet)
  const [filterPnC, setFilterPnC] = useState(false);
  const [filterNacsOnly, setFilterNacsOnly] = useState(false);
  const [minPowerKw, setMinPowerKw] = useState(100);

  // Results State
  const [stations, setStations] = useState<ChargingStation[]>([]);
  // Real driving route for the last successful plan (null = no trustworthy plan to show)
  const [routeGeometry, setRouteGeometry] = useState<RouteGeometryInput | null>(null);
  // The places the current route and stations belong to. Results are only shown
  // while the From/To fields still match these, never mixed with new places.
  const [plannedTrip, setPlannedTrip] = useState<PlannedTrip | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasPlanned, setHasPlanned] = useState(false);
  const [explanation, setExplanation] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);

  const resultCardRef = useRef<HTMLDivElement>(null);
  const tipsSnapshotKeyRef = useRef<string>("");

  const buildTipsKey = (
    orig: string,
    dest: string,
    socStart: number,
    socGoal: number,
    tType: TripType,
    destCharge: boolean,
    unit: DistanceUnit,
    specsId: string,
    weather: WeatherAdjustmentConfig,
    homeActive: boolean,
    pnc: boolean,
    nacs: boolean,
    minKw: number,
    carEstimate: CarRangeEstimateInput | null
  ) =>
    `${orig}|${dest}|${socStart}|${socGoal}|${tType}|${destCharge}|${unit}|${specsId}|${weather.mode}:${weather.customPercent}|${homeActive}|${pnc}|${nacs}|${minKw}|${carEstimate?.rangeValue ?? ''}:${carEstimate?.unit ?? ''}:${carEstimate?.drivingMode ?? ''}`;

  // Run initial default route calculation silently on mount without scrolling
  useEffect(() => {
    handleRouteSearch(
      "Waterloo, ON",
      "Guelph, ON",
      { lat: 43.4643, lng: -80.5204 },
      { lat: 43.5448, lng: -80.2482 },
      false
    );
  }, []);

  const handleRouteSearch = async (
    orig: string,
    dest: string,
    origCoordsOverride?: LatLng | null,
    destCoordsOverride?: LatLng | null,
    userInitiated: boolean = true
  ) => {
    if (!orig || !dest) return;
    setLoading(true);
    setHasPlanned(true);
    setErrorText(null);
    setRouteGeometry(null);
    setPlannedTrip(null);
    setOrigin(orig);
    setDestination(dest);

    const resolvedOrigin =
      origCoordsOverride !== undefined ? origCoordsOverride : (originCoords || getCoordsForCity(orig));
    const resolvedDest =
      destCoordsOverride !== undefined ? destCoordsOverride : (destCoords || getCoordsForCity(dest));

    if (resolvedOrigin) setOriginCoords(resolvedOrigin);
    if (resolvedDest) setDestCoords(resolvedDest);

    if (userInitiated) {
      saveRecentTrip({
        origin: orig,
        destination: dest,
        originCoords: resolvedOrigin,
        destCoords: resolvedDest
      });
      setTimeout(() => {
        resultCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }

    let activeCarRangeInput = carRangeInput;
    let activeRecentDriving = recentDriving;
    if (carRangeSavedAt && Date.now() - carRangeSavedAt > CAR_RANGE_TTL_MS) {
      activeCarRangeInput = '';
      activeRecentDriving = 'mixed';
      setCarRangeInput('');
      setRecentDriving('mixed');
      setCarRangeSavedAt(null);
      safeRemoveStorage(CAR_RANGE_STORAGE_KEY);
    }

    const activeCarRangeEstimate: CarRangeEstimateInput | null = activeCarRangeInput.trim()
      ? {
          rangeValue: Number.isNaN(Number(activeCarRangeInput.trim()))
            ? 0
            : Number(activeCarRangeInput.trim()),
          unit: distanceUnit,
          drivingMode: activeRecentDriving
        }
      : null;

    const searchEndsAtHome = doesTripEndAtHome(tripType, dest, resolvedDest, savedHome);
    const searchHomeChargingActive = canChargeAtHome && searchEndsAtHome;
    const searchDestSafetyActive = tripType === 'one-way' && hasDestinationCharging && !searchHomeChargingActive;
    const searchGoalSoc = searchHomeChargingActive
      ? minAtHomeSoc
      : searchDestSafetyActive
        ? minAtDestSoc
        : arriveWithGoalSoc;

    const activeKey = buildTipsKey(
      orig,
      dest,
      startingSoc,
      searchGoalSoc,
      tripType,
      hasDestinationCharging,
      distanceUnit,
      selectedVehicleSpecs.id,
      weatherAdjustment,
      searchHomeChargingActive,
      filterPnC,
      filterNacsOnly,
      minPowerKw,
      activeCarRangeEstimate
    );

    try {
      const response = await fetch('/api/analyze-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: orig,
          destination: dest,
          originCoords: resolvedOrigin,
          destCoords: resolvedDest,
          routeCoords: [resolvedOrigin, resolvedDest].filter(Boolean),
          startingSoc,
          targetDestinationSoc: searchGoalSoc,
          tripType,
          hasDestinationCharging,
          stopsPreference: 'auto',
          vehicleSpecs: selectedVehicleSpecs,
          weatherAdjustment,
          homeChargingActive: searchHomeChargingActive,
          distanceUnit,
          filterPnC,
          filterNacsOnly,
          minPowerKw,
          carRangeEstimate: activeCarRangeEstimate
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data?.route || !Array.isArray(data.route.coordinates)) {
        // Never fall back to a straight-line or invented plan: show the reason instead.
        setStations([]);
        setRouteGeometry(null);
        setExplanation("");
        tipsSnapshotKeyRef.current = activeKey;
        setErrorText(
          typeof data?.error === 'string'
            ? data.error
            : "Couldn't plan this trip right now. Please try again in a minute."
        );
        return;
      }

      const returnedStations: ChargingStation[] = Array.isArray(data.stations) ? data.stations : [];
      setStations(returnedStations);
      setRouteGeometry({
        coordinates: data.route.coordinates,
        distanceMiles: data.route.distanceMiles,
        durationMinutes: data.route.durationMinutes
      });

      const finalOrigin =
        data.originCoords && typeof data.originCoords.lat === 'number'
          ? data.originCoords
          : resolvedOrigin;
      const finalDest =
        data.destCoords && typeof data.destCoords.lat === 'number'
          ? data.destCoords
          : resolvedDest;

      setOriginCoords(finalOrigin);
      setDestCoords(finalDest);
      setPlannedTrip({
        originInput: orig,
        destInput: dest,
        originCoords: finalOrigin,
        destCoords: finalDest
      });
      tipsSnapshotKeyRef.current = activeKey;
      setExplanation(data.explanation || "");
      setErrorText(null);
    } catch {
      setStations([]);
      setRouteGeometry(null);
      setExplanation("");
      setErrorText("Couldn't reach the trip planner. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleRouteSearch(originInput, destInput, originCoords, destCoords, true);
  };

  const handleSelectRecentTrip = (trip: RecentTrip) => {
    const pOriginCoords = trip.originCoords ?? getCoordsForCity(trip.origin);
    const pDestCoords = trip.destCoords ?? getCoordsForCity(trip.destination);
    setOriginInput(trip.origin);
    setOriginCoords(pOriginCoords);
    setDestInput(trip.destination);
    setDestCoords(pDestCoords);
    handleRouteSearch(trip.origin, trip.destination, pOriginCoords, pDestCoords, true);
  };

  const triggerSwap = () => {
    const tempInput = originInput;
    const tempCoords = originCoords;
    setOriginInput(destInput);
    setOriginCoords(destCoords);
    setDestInput(tempInput);
    setDestCoords(tempCoords);
  };

  const handleResetFilters = () => {
    setFilterPnC(false);
    setFilterNacsOnly(false);
    setMinPowerKw(100);
  };

  // Filter stations
  const filteredStations = stations.filter(s => {
    if (filterPnC && !s.plugAndCharge) return false;
    if (filterNacsOnly && s.connectorType !== 'NACS') return false;
    if (s.speedKw < minPowerKw) return false;
    return true;
  });

  const carRangeEstimate: CarRangeEstimateInput | null = carRangeInput.trim()
    ? {
        rangeValue: Number.isNaN(Number(carRangeInput.trim()))
          ? 0
          : Number(carRangeInput.trim()),
        unit: distanceUnit,
        drivingMode: recentDriving
      }
    : null;

  // Results must only ever combine a route with the places it was planned for.
  const planIsStale = isPlanStale(plannedTrip, originInput, destInput, originCoords, destCoords);
  const plannedOriginCoords = plannedTrip?.originCoords ?? null;
  const plannedDestCoords = plannedTrip?.destCoords ?? null;
  const showResults = hasPlanned && (loading || (Boolean(routeGeometry) && Boolean(plannedTrip) && !planIsStale));

  // Calculate telemetry (always automatic stop planning)
  const routeSummary = calculateRouteChargeTelemetry(
    startingSoc,
    plannedOriginCoords,
    plannedDestCoords,
    filteredStations,
    selectedVehicleSpecs,
    activePlannedGoalSoc,
    tripType,
    hasDestinationCharging,
    'auto',
    weatherAdjustment,
    plannedHomeChargingActive,
    carRangeEstimate,
    routeGeometry
  );

  // Keep Charging tips numbers synchronized whenever live controls (weather, units, SoC, trip type, home charging, car range) change
  const currentTipsKey = buildTipsKey(
    origin,
    destination,
    startingSoc,
    activePlannedGoalSoc,
    tripType,
    hasDestinationCharging,
    distanceUnit,
    selectedVehicleSpecs.id,
    weatherAdjustment,
    plannedHomeChargingActive,
    filterPnC,
    filterNacsOnly,
    minPowerKw,
    carRangeEstimate
  );

  useEffect(() => {
    if (!hasPlanned || loading || !plannedOriginCoords || !plannedDestCoords || planIsStale) return;
    if (tipsSnapshotKeyRef.current && tipsSnapshotKeyRef.current !== currentTipsKey) {
      tipsSnapshotKeyRef.current = currentTipsKey;
      const borderInfo = detectCanadaUsBorderCrossings(
        origin,
        destination,
        plannedOriginCoords,
        plannedDestCoords,
        tripType
      );
      setExplanation(
        buildFallbackChargingTips({
          origin,
          destination,
          routeSummary,
          specs: selectedVehicleSpecs,
          distanceUnit,
          borderInfo,
          weatherAdjustment
        })
      );
    }
  }, [
    hasPlanned,
    loading,
    currentTipsKey,
    origin,
    destination,
    plannedOriginCoords,
    plannedDestCoords,
    planIsStale,
    tripType,
    routeSummary,
    selectedVehicleSpecs,
    distanceUnit,
    weatherAdjustment
  ]);

  const effectiveRangeInfo = getEffectiveConsumptionAndRange(
    selectedVehicleSpecs,
    startingSoc,
    weatherAdjustment,
    carRangeEstimate
  );
  const startingRangeMiles = Math.round((startingSoc / 100) * effectiveRangeInfo.effectiveRangeMiles);

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060a14] text-slate-900 dark:text-slate-100 font-sans text-[15px] transition-colors">
      {/* 1. Single-Line Header (never wraps) */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#060a14]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <svg
              width="24"
              height="24"
              viewBox="0 0 64 64"
              fill="none"
              className="w-6 h-6 shrink-0"
              aria-hidden="true"
            >
              <rect width="64" height="64" rx="14" fill="#0B1424" />
              <path
                d="M 15.5 46.5 C 22.5 46.5, 24.5 32, 32 32 C 39.5 32, 41.5 17.5, 48.5 17.5"
                stroke="#22D3EE"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <circle cx="15.5" cy="46.5" r="3.5" fill="#10B981" />
              <circle cx="48.5" cy="17.5" r="3.5" fill="#22D3EE" />
              <circle cx="32" cy="32" r="11.5" fill="#06B6D4" stroke="#0B1424" strokeWidth="2.5" />
              <path
                d="M 33.4 24.5 L 27.2 32.8 H 31.7 L 30.6 39.5 L 36.8 31.2 H 32.3 Z"
                fill="#0B1424"
              />
            </svg>
            <span className="text-[18px] font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              EV Charge Stops
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
            aria-label="Open settings"
            title="Settings"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* 2. Single-Column Content */}
      <main className="max-w-xl mx-auto p-4 space-y-3">
        {activePage === 'guide' ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setActivePage('planner')}
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] text-[14px] font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to planner</span>
            </button>

            <UserGuide
              specs={selectedVehicleSpecs}
              unit={distanceUnit}
              onToggleUnit={handleToggleUnit}
              onNavigateToPlanner={(preset) => {
                setActivePage('planner');
                if (preset) {
                  const pOriginCoords = getCoordsForCity(preset.origin);
                  const pDestCoords = getCoordsForCity(preset.destination);
                  setOriginInput(preset.origin);
                  setOriginCoords(pOriginCoords);
                  setDestInput(preset.destination);
                  setDestCoords(pDestCoords);
                  handleRouteSearch(preset.origin, preset.destination, pOriginCoords, pDestCoords, true);
                }
              }}
            />
          </div>
        ) : (
          <>
            {/* Trip Card */}
            <TripPlannerForm
              originInput={originInput}
              destInput={destInput}
              setOriginInput={setOriginInput}
              setDestInput={setDestInput}
              originCoords={originCoords}
              destCoords={destCoords}
              setOriginCoords={setOriginCoords}
              setDestCoords={setDestCoords}
              triggerSwap={triggerSwap}
              handleFormSubmit={handleFormSubmit}
              loading={loading}
              tripType={tripType}
              setTripType={setTripType}
              hasDestinationCharging={hasDestinationCharging}
              setHasDestinationCharging={setHasDestinationCharging}
              startingSoc={startingSoc}
              setStartingSoc={setStartingSoc}
              targetDestinationSoc={activeFormGoalSoc}
              setTargetDestinationSoc={setActiveFormGoalSoc}
              startingRangeMiles={startingRangeMiles}
              isWinterActive={effectiveRangeInfo.isWinterActive}
              homeChargingActive={formHomeChargingActive}
              destChargingSafetyActive={formDestSafetyActive}
              distanceUnit={distanceUnit}
              carRangeInput={carRangeInput}
              setCarRangeInput={handleSetCarRangeInput}
              recentDriving={recentDriving}
              setRecentDriving={handleSetRecentDriving}
              carRangeStatus={effectiveRangeInfo.carRangeEvaluation}
              recentTrips={recentTrips}
              onSelectRecentTrip={handleSelectRecentTrip}
            />

            {errorText && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 flex items-start gap-2 text-[13px] text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Result Card */}
            {hasPlanned && !loading && planIsStale && routeGeometry && (
              <div
                role="status"
                className="bg-slate-100 dark:bg-[#111a2e] border border-slate-300 dark:border-slate-700 rounded-xl p-3 flex items-start gap-2 text-[14px] text-slate-700 dark:text-slate-200"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>You changed the trip. Press <strong>Plan trip</strong> to see charging stops for the new places.</span>
              </div>
            )}

            {showResults && !loading && (routeSummary.chargerGaps?.length ?? 0) > 0 && (
              <div
                role="alert"
                className="bg-amber-500/15 border-2 border-amber-500 rounded-xl p-3 flex items-start gap-2 text-[14px] text-amber-900 dark:text-amber-200"
              >
                <AlertCircle className="w-5 h-5 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">Charging gap on this route</div>
                  {routeSummary.chargerGaps!.map((g, i) => (
                    <div key={i}>
                      No compatible Supercharger within your range between{' '}
                      <strong>{g.fromLabel === 'Start' ? formatShortPlaceName(origin) : g.fromLabel}</strong> and{' '}
                      <strong>{g.toLabel === 'Destination' ? formatShortPlaceName(destination) : g.toLabel}</strong>{' '}
                      ({distanceUnit === 'km' ? `${Math.round(g.lengthMiles * KM_PER_MILE)} km` : `${g.lengthMiles} mi`}).
                    </div>
                  ))}
                  <div className="text-[13px] opacity-90">
                    Charge higher before this stretch, or use a CCS or Level 2 charger along it.
                  </div>
                </div>
              </div>
            )}

            {showResults && (
              <div ref={resultCardRef} className="scroll-mt-16">
                <ItineraryResults
                  origin={origin}
                  destination={destination}
                  originCoords={plannedOriginCoords}
                  destCoords={plannedDestCoords}
                  tripType={tripType}
                  routeSummary={routeSummary}
                  loading={loading}
                  startingSoc={startingSoc}
                  distanceUnit={distanceUnit}
                  targetDestinationSoc={activePlannedGoalSoc}
                  filteredStations={filteredStations}
                  allStations={stations}
                  selectedStationId={selectedStationId}
                  onSelectStation={setSelectedStationId}
                  onResetFilters={handleResetFilters}
                  specs={selectedVehicleSpecs}
                  weatherAdjustment={weatherAdjustment}
                  carRangeEstimate={carRangeEstimate}
                  explanation={explanation}
                  theme={resolvedTheme}
                  routePath={routeGeometry?.coordinates ?? null}
                />
                {!loading && routeGeometry && (
                  <p className="mt-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Charger locations: U.S. DOE / NREL Alternative Fuels Data Center. Route: OpenRouteService.
                    Live stall availability isn't shown, so check the Tesla app before you go.
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Settings Sheet */}
      <SettingsSheet
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        specs={selectedVehicleSpecs}
        onOpenVehicleModal={(tab = 'catalog') => {
          setVehicleModalTab(tab);
          setIsSettingsOpen(false);
          setIsVehicleModalOpen(true);
        }}
        distanceUnit={distanceUnit}
        onToggleUnit={handleToggleUnit}
        themeMode={themeMode}
        onSetTheme={handleSetTheme}
        weatherAdjustment={weatherAdjustment}
        onSetWeatherAdjustment={handleSetWeatherAdjustment}
        canChargeAtHome={canChargeAtHome}
        onSetCanChargeAtHome={handleSetCanChargeAtHome}
        savedHome={savedHome}
        onSetSavedHome={handleSetSavedHome}
        filterPnC={filterPnC}
        setFilterPnC={setFilterPnC}
        filterNacsOnly={filterNacsOnly}
        setFilterNacsOnly={setFilterNacsOnly}
        minPowerKw={minPowerKw}
        setMinPowerKw={setMinPowerKw}
        onResetFilters={handleResetFilters}
        onOpenUserGuide={() => setActivePage('guide')}
      />

      {/* Vehicle Selector & Customizer Modal */}
      {isVehicleModalOpen && (
        <VehicleSelectorModal
          currentSpecs={selectedVehicleSpecs}
          unit={distanceUnit}
          initialTab={vehicleModalTab}
          onSelectVehicle={handleSelectVehicle}
          onClose={() => setIsVehicleModalOpen(false)}
        />
      )}
    </div>
  );
}

export default App;

