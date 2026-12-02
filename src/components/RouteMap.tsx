import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ChargingStation, LatLng, DistanceUnit } from '../types';
import { CalculatedStationStop, TripType } from '../utils/routeCalculator';
import { formatDistance } from '../utils/unitConverter';
import { RefreshCw, Maximize2, Minimize2 } from 'lucide-react';

interface RouteMapProps {
  originName: string;
  destinationName: string;
  originCoords: LatLng | null;
  destCoords: LatLng | null;
  allCorridorStations: ChargingStation[];
  calculatedStops: CalculatedStationStop[];
  isDirectRoute: boolean;
  targetDestinationSoc: number;
  selectedStationId: string | null;
  onSelectStation: (id: string | null) => void;
  tripType?: TripType;
  returnArrivalSoc?: number;
  unit?: DistanceUnit;
  theme?: 'light' | 'dark';
  showOptionalStations?: boolean;
  maxChargeRateKw?: number;
  vehicleModel?: string;
  /** Real driving route geometry. When present it is drawn instead of straight lines. */
  routePath?: LatLng[] | null;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  originName,
  destinationName,
  originCoords,
  destCoords,
  allCorridorStations,
  calculatedStops,
  isDirectRoute,
  targetDestinationSoc,
  selectedStationId,
  onSelectStation,
  tripType = 'one-way',
  returnArrivalSoc,
  unit = 'km' as DistanceUnit,
  theme = 'dark',
  showOptionalStations = false,
  maxChargeRateKw = 150,
  vehicleModel = 'bZ',
  routePath = null
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  const [isExpanded, setIsExpanded] = useState(false);

  const plannedStopMap = new Map<string, { stop: CalculatedStationStop; stopNumber: number }>();
  calculatedStops.forEach((s, idx) => {
    plannedStopMap.set(s.station.id, { stop: s, stopNumber: idx + 1 });
  });

  // Invalidate map size when expanded state or coordinates change
  useEffect(() => {
    const t1 = setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
      handleRecenter();
    }, 120);
    const t2 = setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 350);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isExpanded, originCoords, destCoords]);

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const initialLat = originCoords?.lat ?? 43.4643;
    const initialLng = originCoords?.lng ?? -80.5204;

    const map = L.map(mapContainerRef.current, {
      center: [initialLat, initialLng],
      zoom: 8,
      zoomControl: false,
      attributionControl: false
    });

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: ['a', 'b', 'c'],
      className: theme === 'dark' ? 'dark-map-tiles' : 'light-map-tiles',
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    const layerGroup = L.layerGroup().addTo(map);
    layerGroupRef.current = layerGroup;
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update tiles on theme change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const newTileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: ['a', 'b', 'c'],
      className: theme === 'dark' ? 'dark-map-tiles' : 'light-map-tiles',
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    if (newTileLayer.bringToBack) {
      newTileLayer.bringToBack();
    }
    tileLayerRef.current = newTileLayer;
  }, [theme]);

  // Update markers and route polylines
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    const boundsLatLngs: L.LatLng[] = [];
    const outboundCoords: L.LatLngExpression[] = [];
    const returnCoords: L.LatLngExpression[] = [];

    // 1. Origin Marker
    if (originCoords) {
      const origLatLng = L.latLng(originCoords.lat, originCoords.lng);
      boundsLatLngs.push(origLatLng);
      outboundCoords.push(origLatLng);

      const originIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="relative flex items-center justify-center transform -translate-x-1/2 -translate-y-1/2 cursor-pointer">
            <div class="flex items-center justify-center w-7 h-7 rounded-full bg-emerald-500 text-slate-950 border-2 border-white">
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>
            </div>
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const origMarker = L.marker(origLatLng, { icon: originIcon }).addTo(layerGroup);
      origMarker.bindPopup(`
        <div class="p-1 font-sans text-slate-900 min-w-[160px]">
          <div class="text-[12px] text-emerald-700 font-semibold">${tripType === 'two-way' ? 'Start & return' : 'Start'}</div>
          <div class="font-semibold text-[14px] text-slate-950 mt-0.5">${originName}</div>
          ${tripType === 'two-way' && returnArrivalSoc !== undefined ? `<div class="text-[12px] text-slate-600 mt-0.5">Return arrival: ${returnArrivalSoc}%</div>` : ''}
        </div>
      `);
    }

    // 2. Planned Charging Stops
    const outboundStops = calculatedStops.filter(s => s.legType !== 'return');
    const returnStops = calculatedStops.filter(s => s.legType === 'return');

    outboundStops.forEach(s => {
      outboundCoords.push(L.latLng(s.station.position.lat, s.station.position.lng));
    });

    if (destCoords) {
      outboundCoords.push(L.latLng(destCoords.lat, destCoords.lng));
    }

    if (tripType === 'two-way' && destCoords && originCoords) {
      returnCoords.push(L.latLng(destCoords.lat, destCoords.lng));
      returnStops.forEach(s => {
        returnCoords.push(L.latLng(s.station.position.lat, s.station.position.lng));
      });
      returnCoords.push(L.latLng(originCoords.lat, originCoords.lng));
    }

    calculatedStops.forEach((stopItem, idx) => {
      const station = stopItem.station;
      const stationLatLng = L.latLng(station.position.lat, station.position.lng);
      boundsLatLngs.push(stationLatLng);

      const isSelected = selectedStationId === station.id;
      const stopNumber = idx + 1;

      const markerHtml = `
        <div class="relative flex items-center justify-center transform -translate-x-1/2 -translate-y-1/2 cursor-pointer">
          <div class="flex items-center justify-center w-7 h-7 rounded-full ${
            isSelected
              ? 'bg-cyan-400 text-slate-950 ring-2 ring-cyan-500 scale-110'
              : 'bg-cyan-500 text-slate-950 border-2 border-white'
          } font-semibold text-[12px]">
            ${stopNumber}
          </div>
        </div>
      `;

      const stationIcon = L.divIcon({
        className: 'custom-map-pin',
        html: markerHtml,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const marker = L.marker(stationLatLng, { icon: stationIcon }).addTo(layerGroup);
      marker.on('click', () => {
        onSelectStation(station.id);
      });

      marker.bindPopup(`
        <div class="p-1.5 font-sans text-slate-900 min-w-[200px]">
          <div class="text-[12px] font-semibold text-cyan-700">Stop ${stopNumber}</div>
          <div class="font-semibold text-[14px] text-slate-950 mt-0.5">${station.name}</div>
          <div class="text-[12px] text-slate-600 mt-0.5">${station.address}</div>
          <div class="text-[12px] text-slate-800 mt-1.5 pt-1.5 border-t border-slate-200">
            Arrive ${stopItem.arrivalSoc <= 0 ? '0%' : `${stopItem.arrivalSoc}%`} → charge to ${stopItem.targetDepartureSoc}% · ${stopItem.estimatedChargeMinutes} min
          </div>
          <div class="text-[12px] text-slate-500 mt-0.5">
            ${formatDistance(stopItem.distanceFromOriginMiles, unit)} from start · Up to ${Math.min(station.speedKw, maxChargeRateKw)} kW for your ${vehicleModel}
          </div>
        </div>
      `);

      if (isSelected) {
        marker.openPopup();
      }
    });

    // 3. Optional / Backup Corridor Chargers (shown when toggled or selected from Backup row)
    allCorridorStations.forEach((station) => {
      if (plannedStopMap.has(station.id)) return;
      if (!showOptionalStations && selectedStationId !== station.id) return;

      const stationLatLng = L.latLng(station.position.lat, station.position.lng);
      boundsLatLngs.push(stationLatLng);

        const isSelected = selectedStationId === station.id;

        const markerHtml = `
          <div class="relative flex items-center justify-center transform -translate-x-1/2 -translate-y-1/2 cursor-pointer">
            <div class="flex items-center justify-center w-5 h-5 rounded-full ${
              isSelected
                ? 'bg-cyan-400 text-slate-950 border-2 border-white'
                : 'bg-slate-700 text-slate-200 border border-slate-400'
            }">
              <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
            </div>
          </div>
        `;

        const stationIcon = L.divIcon({
          className: 'custom-map-pin',
          html: markerHtml,
          iconSize: [20, 20],
          iconAnchor: [10, 10]
        });

        const marker = L.marker(stationLatLng, { icon: stationIcon }).addTo(layerGroup);
        marker.on('click', () => {
          onSelectStation(station.id);
        });

        marker.bindPopup(`
          <div class="p-1.5 font-sans text-slate-900 min-w-[180px]">
            <div class="text-[12px] text-slate-500">Backup charger</div>
            <div class="font-semibold text-[14px] text-slate-950 mt-0.5">${station.name}</div>
            <div class="text-[12px] text-slate-600 mt-0.5">${station.address}</div>
            <div class="text-[12px] text-slate-700 mt-1">
              Up to ${Math.min(station.speedKw, maxChargeRateKw)} kW for your ${vehicleModel}
            </div>
          </div>
        `);

        if (isSelected) {
          marker.openPopup();
        }
    });

    // 4. Destination Marker
    if (destCoords) {
      const destLatLng = L.latLng(destCoords.lat, destCoords.lng);
      boundsLatLngs.push(destLatLng);

      const destIcon = L.divIcon({
        className: 'custom-map-pin',
        html: `
          <div class="relative flex items-center justify-center transform -translate-x-1/2 -translate-y-1/2 cursor-pointer">
            <div class="flex items-center justify-center w-7 h-7 rounded-full ${
              tripType === 'two-way' ? 'bg-amber-500 text-slate-950' : 'bg-red-500 text-white'
            } border-2 border-white">
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
            </div>
          </div>
        `,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const destMarker = L.marker(destLatLng, { icon: destIcon }).addTo(layerGroup);
      destMarker.bindPopup(`
        <div class="p-1 font-sans text-slate-900 min-w-[160px]">
          <div class="text-[12px] font-semibold ${tripType === 'two-way' ? 'text-amber-700' : 'text-red-600'}">
            ${tripType === 'two-way' ? 'Turnaround' : 'Destination'}
          </div>
          <div class="font-semibold text-[14px] text-slate-950 mt-0.5">${destinationName}</div>
          <div class="text-[12px] text-slate-600 mt-0.5">Goal: ${targetDestinationSoc}%</div>
        </div>
      `);
    }

    // 5. Route Polylines
    if (routePath && routePath.length > 1) {
      // Real driving route from the routing provider (same road both ways for round trips)
      const roadLatLngs = routePath.map(p => L.latLng(p.lat, p.lng));
      roadLatLngs.forEach(ll => boundsLatLngs.push(ll));
      L.polyline(roadLatLngs, {
        color: isDirectRoute || calculatedStops.length === 0 ? '#10b981' : '#06b6d4',
        weight: 4,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(layerGroup);
    } else if (outboundCoords.length > 1) {
      L.polyline(outboundCoords, {
        color: isDirectRoute || calculatedStops.length === 0 ? '#10b981' : '#06b6d4',
        weight: 4,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(layerGroup);
    }

    if (!(routePath && routePath.length > 1) && tripType === 'two-way' && returnCoords.length > 1) {
      L.polyline(returnCoords, {
        color: '#22d3ee',
        weight: 3,
        opacity: 0.75,
        dashArray: '6, 8',
        lineCap: 'round'
      }).addTo(layerGroup);
    }

    // 6. Fit Bounds
    if (boundsLatLngs.length > 0) {
      const bounds = L.latLngBounds(boundsLatLngs);
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          padding: [28, 28],
          maxZoom: 12
        });
      }
    }
  }, [originCoords, destCoords, allCorridorStations, calculatedStops, isDirectRoute, targetDestinationSoc, selectedStationId, showOptionalStations, tripType, returnArrivalSoc, unit, routePath]);

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const points: L.LatLng[] = [];
    if (originCoords) points.push(L.latLng(originCoords.lat, originCoords.lng));
    calculatedStops.forEach(s => points.push(L.latLng(s.station.position.lat, s.station.position.lng)));
    if (destCoords) points.push(L.latLng(destCoords.lat, destCoords.lng));

    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: 12 });
    }
  };

  return (
    <div className="space-y-2">
      {/* Compact Map Controls */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleRecenter}
          className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111a2e] hover:border-cyan-500 text-[13px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
          <span>Fit</span>
        </button>

        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111a2e] hover:border-cyan-500 text-[13px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          aria-label={isExpanded ? 'Collapse map' : 'Expand map'}
        >
          {isExpanded ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Collapse</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Expand</span>
            </>
          )}
        </button>
      </div>

      {/* Map Viewport */}
      <div
        className={`relative w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 transition-all duration-200 ${
          isExpanded ? 'h-[380px] sm:h-[440px]' : 'h-[160px]'
        }`}
      >
        <div ref={mapContainerRef} className="w-full h-full z-10" />

        {!isExpanded && (
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="absolute inset-0 z-20 bg-transparent cursor-pointer"
            aria-label="Tap to expand map"
          />
        )}
      </div>
    </div>
  );
};

export default RouteMap;
