import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MapPin,
  Crosshair,
  Loader2,
  X,
  Building2,
  Zap,
  MapPinned,
  Compass,
  AlertCircle
} from 'lucide-react';
import { LatLng } from '../types';

export interface AddressSuggestion {
  id: string;
  displayName: string;
  mainText: string;
  secondaryText: string;
  lat: number;
  lng: number;
  type: 'city' | 'address' | 'poi' | 'supercharger';
}

interface LocationInputProps {
  id: string;
  label: string;
  icon?: React.ReactNode;
  placeholder?: string;
  value: string;
  onChange: (value: string, coords?: LatLng | null) => void;
  onSelectLocation?: (name: string, coords: LatLng) => void;
  disabled?: boolean;
  required?: boolean;
  enableCurrentLocation?: boolean;
}

export const LocationInput: React.FC<LocationInputProps> = ({
  id,
  label,
  icon,
  placeholder = 'Enter city or address',
  value,
  onChange,
  onSelectLocation,
  disabled = false,
  required = false,
  enableCurrentLocation = true
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [locatingUser, setLocatingUser] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSelectedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const fetchSuggestions = useCallback(async (queryText: string) => {
    if (!queryText || queryText.trim().length < 2) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`/api/address-lookup?q=${encodeURIComponent(queryText.trim())}`);
      if (response.ok) {
        const data = await response.json();
        setSuggestions(data.suggestions || []);
      } else {
        setSuggestions([]);
      }
    } catch {
      setSuggestions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    onChange(newValue, null);
    setGeoError(null);
    setSelectedIndex(-1);
    setIsOpen(true);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      fetchSuggestions(newValue);
    }, 220);
  };

  const handleSelectSuggestion = (suggestion: AddressSuggestion) => {
    onChange(suggestion.displayName, { lat: suggestion.lat, lng: suggestion.lng });
    if (onSelectLocation) {
      onSelectLocation(suggestion.displayName, { lat: suggestion.lat, lng: suggestion.lng });
    }
    setIsOpen(false);
    setSelectedIndex(-1);
  };

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported by your browser.');
      return;
    }

    setLocatingUser(true);
    setGeoError(null);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        try {
          const response = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`);
          if (response.ok) {
            const data = await response.json();
            const displayName = data.displayName || `Current location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
            onChange(displayName, { lat, lng });
            if (onSelectLocation) {
              onSelectLocation(displayName, { lat, lng });
            }
          } else {
            const fallbackName = `Current location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
            onChange(fallbackName, { lat, lng });
            if (onSelectLocation) {
              onSelectLocation(fallbackName, { lat, lng });
            }
          }
        } catch {
          const fallbackName = `Current location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
          onChange(fallbackName, { lat, lng });
          if (onSelectLocation) {
            onSelectLocation(fallbackName, { lat, lng });
          }
        } finally {
          setLocatingUser(false);
          setIsOpen(false);
        }
      },
      (err) => {
        setLocatingUser(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError('Location access denied. Enable location permission in browser settings.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError('Location info currently unavailable.');
        } else if (err.code === err.TIMEOUT) {
          setGeoError('Location request timed out. Please try again.');
        } else {
          setGeoError('Unable to retrieve current location.');
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 }
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown') {
        setIsOpen(true);
      }
      return;
    }

    const totalOptions = suggestions.length + (enableCurrentLocation ? 1 : 0);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % totalOptions);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex === 0 && enableCurrentLocation) {
        handleUseCurrentLocation();
      } else if (selectedIndex > 0 && enableCurrentLocation) {
        const suggestion = suggestions[selectedIndex - 1];
        if (suggestion) handleSelectSuggestion(suggestion);
      } else if (selectedIndex >= 0 && !enableCurrentLocation) {
        const suggestion = suggestions[selectedIndex];
        if (suggestion) handleSelectSuggestion(suggestion);
      } else if (suggestions.length > 0) {
        handleSelectSuggestion(suggestions[0]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setSelectedIndex(-1);
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange('', null);
    setGeoError(null);
    setSuggestions([]);
    inputRef.current?.focus();
  };

  const renderTypeLabel = (type: AddressSuggestion['type']) => {
    switch (type) {
      case 'city':
        return <span className="text-[12px] text-cyan-600 dark:text-cyan-400">City</span>;
      case 'supercharger':
        return <span className="text-[12px] text-amber-600 dark:text-amber-400">Supercharger</span>;
      case 'poi':
        return <span className="text-[12px] text-slate-500 dark:text-slate-400">Place</span>;
      default:
        return <span className="text-[12px] text-slate-500 dark:text-slate-400">Address</span>;
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={`relative w-full bg-slate-50 dark:bg-[#111a2e] border rounded-xl transition-colors ${
          isOpen
            ? 'border-cyan-500'
            : 'border-slate-200 dark:border-slate-800 focus-within:border-cyan-500'
        }`}
      >
        <label
          htmlFor={id}
          className="block pt-2.5 pl-10 pr-24 text-[12px] font-normal text-slate-500 dark:text-slate-400 leading-none"
        >
          {label}
        </label>

        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-cyan-600 dark:text-cyan-400">
          {icon || <MapPin className="h-4 w-4" />}
        </div>

        <input
          ref={inputRef}
          id={id}
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={handleInputChange}
          onFocus={() => {
            setIsOpen(true);
            if (value.trim().length >= 2 && suggestions.length === 0) {
              fetchSuggestions(value);
            }
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          required={required}
          autoComplete="off"
          className="w-full bg-transparent pt-1 pb-2.5 pl-10 pr-24 text-[15px] font-normal text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 outline-none"
        />

        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center">
          {loading && (
            <div className="p-2 text-cyan-600 dark:text-cyan-400">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          )}

          {value && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-100 transition-colors cursor-pointer"
              title="Clear"
              aria-label={`Clear ${label}`}
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {enableCurrentLocation && (
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={locatingUser || disabled}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                locatingUser
                  ? 'text-cyan-500'
                  : 'text-cyan-600 dark:text-cyan-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
              }`}
              title="Use current location"
              aria-label={`Use current location for ${label}`}
            >
              {locatingUser ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Crosshair className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </div>

      {geoError && (
        <div className="mt-1.5 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center gap-2 text-[13px] text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{geoError}</span>
          <button
            type="button"
            onClick={() => setGeoError(null)}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
            aria-label="Dismiss location error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isOpen && (
        <div
          id={`${id}-suggestions`}
          className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 rounded-xl z-50 overflow-hidden max-h-[300px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 shadow-lg"
        >
          {enableCurrentLocation && (
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              disabled={locatingUser}
              className={`w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-center justify-between transition-colors cursor-pointer ${
                selectedIndex === 0
                  ? 'bg-cyan-500/10 text-slate-900 dark:text-slate-100'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <Crosshair className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <div>
                  <div className="text-[14px] font-semibold text-cyan-700 dark:text-cyan-400">
                    {locatingUser ? 'Getting current location...' : 'Use current location'}
                  </div>
                  <div className="text-[12px] text-slate-500 dark:text-slate-400">
                    Detect GPS coordinates
                  </div>
                </div>
              </div>
              <span className="text-[12px] text-slate-500 dark:text-slate-400">GPS</span>
            </button>
          )}

          {suggestions.length > 0 ? (
            suggestions.map((item, idx) => {
              const itemIndex = enableCurrentLocation ? idx + 1 : idx;
              const isSelected = selectedIndex === itemIndex;

              return (
                <button
                  key={item.id || idx}
                  type="button"
                  onClick={() => handleSelectSuggestion(item)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-cyan-500/10 text-slate-900 dark:text-slate-100'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-slate-400 dark:text-slate-500 shrink-0">
                      {item.type === 'city' ? (
                        <Building2 className="w-4 h-4" />
                      ) : item.type === 'supercharger' ? (
                        <Zap className="w-4 h-4 text-cyan-500" />
                      ) : (
                        <MapPinned className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.mainText}
                      </div>
                      {item.secondaryText && (
                        <div className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                          {item.secondaryText}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">{renderTypeLabel(item.type)}</div>
                </button>
              );
            })
          ) : value.trim().length >= 2 && !loading ? (
            <div className="p-4 text-center text-[13px] text-slate-500 dark:text-slate-400">
              <Compass className="w-4 h-4 mx-auto mb-1 text-slate-400" />
              <span>No exact match found. Tap Plan trip to route directly.</span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};

export default LocationInput;
