import { LatLng } from '../types';

export interface LocationIndexItem {
  mainText: string;
  secondaryText: string;
  displayName: string;
  lat: number;
  lng: number;
  type: 'city' | 'address' | 'poi' | 'supercharger';
}

// Distance helper using Haversine formula (in miles)
export function getDistance(p1: LatLng, p2: LatLng): number {
  const R = 3958.8; // Radius of the Earth in miles
  const dLat = (p2.lat - p1.lat) * Math.PI / 180;
  const dLng = (p2.lng - p1.lng) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(p1.lat * Math.PI / 180) * Math.cos(p2.lat * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export const POPULAR_LOCATIONS_INDEX: LocationIndexItem[] = [
  { mainText: "Waterloo", secondaryText: "Ontario, Canada", displayName: "Waterloo, ON, Canada", lat: 43.4643, lng: -80.5204, type: "city" },
  { mainText: "Guelph", secondaryText: "Ontario, Canada", displayName: "Guelph, ON, Canada", lat: 43.5448, lng: -80.2482, type: "city" },
  { mainText: "Kitchener", secondaryText: "Ontario, Canada", displayName: "Kitchener, ON, Canada", lat: 43.4516, lng: -80.4925, type: "city" },
  { mainText: "Cambridge", secondaryText: "Ontario, Canada", displayName: "Cambridge, ON, Canada", lat: 43.3616, lng: -80.3144, type: "city" },
  { mainText: "Toronto", secondaryText: "Ontario, Canada", displayName: "Toronto, ON, Canada", lat: 43.6532, lng: -79.3832, type: "city" },
  { mainText: "Mississauga", secondaryText: "Ontario, Canada", displayName: "Mississauga, ON, Canada", lat: 43.5890, lng: -79.6441, type: "city" },
  { mainText: "Hamilton", secondaryText: "Ontario, Canada", displayName: "Hamilton, ON, Canada", lat: 43.2557, lng: -79.8711, type: "city" },
  { mainText: "London", secondaryText: "Ontario, Canada", displayName: "London, ON, Canada", lat: 42.9849, lng: -81.2453, type: "city" },
  { mainText: "Kingston", secondaryText: "Ontario, Canada", displayName: "Kingston, ON, Canada", lat: 44.2312, lng: -76.4860, type: "city" },
  { mainText: "Ottawa", secondaryText: "Ontario, Canada", displayName: "Ottawa, ON, Canada", lat: 45.4215, lng: -75.6972, type: "city" },
  { mainText: "Montreal", secondaryText: "Quebec, Canada", displayName: "Montreal, QC, Canada", lat: 45.5017, lng: -73.5673, type: "city" },
  { mainText: "Quebec City", secondaryText: "Quebec, Canada", displayName: "Quebec City, QC, Canada", lat: 46.8139, lng: -71.2080, type: "city" },
  { mainText: "Vancouver", secondaryText: "British Columbia, Canada", displayName: "Vancouver, BC, Canada", lat: 49.2827, lng: -123.1207, type: "city" },
  { mainText: "Calgary", secondaryText: "Alberta, Canada", displayName: "Calgary, AB, Canada", lat: 51.0447, lng: -114.0719, type: "city" },
  { mainText: "Edmonton", secondaryText: "Alberta, Canada", displayName: "Edmonton, AB, Canada", lat: 53.5461, lng: -113.4938, type: "city" },
  { mainText: "New York", secondaryText: "New York, United States", displayName: "New York, NY, USA", lat: 40.7128, lng: -74.0060, type: "city" },
  { mainText: "Los Angeles", secondaryText: "California, United States", displayName: "Los Angeles, CA, USA", lat: 34.0522, lng: -118.2437, type: "city" },
  { mainText: "Chicago", secondaryText: "Illinois, United States", displayName: "Chicago, IL, USA", lat: 41.8781, lng: -87.6298, type: "city" },
  { mainText: "Austin", secondaryText: "Texas, United States", displayName: "Austin, TX, USA", lat: 30.2672, lng: -97.7431, type: "city" },
  { mainText: "Dallas", secondaryText: "Texas, United States", displayName: "Dallas, TX, USA", lat: 32.7767, lng: -96.7970, type: "city" },
  { mainText: "Houston", secondaryText: "Texas, United States", displayName: "Houston, TX, USA", lat: 29.7604, lng: -95.3698, type: "city" },
  { mainText: "Las Vegas", secondaryText: "Nevada, United States", displayName: "Las Vegas, NV, USA", lat: 36.1699, lng: -115.1398, type: "city" },
  { mainText: "San Francisco", secondaryText: "California, United States", displayName: "San Francisco, CA, USA", lat: 37.7749, lng: -122.4194, type: "city" },
  { mainText: "Seattle", secondaryText: "Washington, United States", displayName: "Seattle, WA, USA", lat: 47.6062, lng: -122.3321, type: "city" },
  { mainText: "Washington", secondaryText: "District of Columbia, United States", displayName: "Washington, DC, USA", lat: 38.9072, lng: -77.0369, type: "city" },
  { mainText: "Boston", secondaryText: "Massachusetts, United States", displayName: "Boston, MA, USA", lat: 42.3601, lng: -71.0589, type: "city" },
  { mainText: "Philadelphia", secondaryText: "Pennsylvania, United States", displayName: "Philadelphia, PA, USA", lat: 39.9526, lng: -75.1652, type: "city" },
  { mainText: "Detroit", secondaryText: "Michigan, United States", displayName: "Detroit, MI, USA", lat: 42.3314, lng: -83.0458, type: "city" },
  { mainText: "Buffalo", secondaryText: "New York, United States", displayName: "Buffalo, NY, USA", lat: 42.8864, lng: -78.8784, type: "city" },
  { mainText: "Buffalo Airport", secondaryText: "Buffalo Niagara International Airport, NY", displayName: "Buffalo Niagara International Airport, Buffalo, NY", lat: 42.9405, lng: -78.7322, type: "poi" },
  { mainText: "University of Guelph-Humber", secondaryText: "Toronto, Ontario, Canada", displayName: "University of Guelph-Humber, Toronto, ON", lat: 43.7280, lng: -79.6060, type: "poi" }
];
