import { LatLng } from '../types';
import { TripType } from './routeCalculator';

export type NorthAmericaCountry = 'CA' | 'US' | 'UNKNOWN';

export interface BorderCrossingInfo {
  crossesBorder: boolean;
  crossingCount: number;
  minutesPerCrossing: number;
  totalBorderMinutes: number;
  originCountry: NorthAmericaCountry;
  destCountry: NorthAmericaCountry;
}

const CA_PROVINCE_NAMES =
  /\b(canada|ontario|quebec|québec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland|prince edward island)\b/i;
const CA_PROVINCE_CODES =
  /(?:,\s*|\s+)(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE)(?:\b|,|$)/i;
const CA_CITIES =
  /\b(waterloo|kitchener|cambridge|guelph|toronto|mississauga|hamilton|st\.?\s*catharines|grimsby|stoney creek|oakville|burlington|london,\s*on|kingston,\s*on|ottawa|montreal|quebec city|vancouver|calgary|edmonton|windsor,\s*on|cornwall,\s*on|oshawa|belleville|brockville|woodstock,\s*on|niagara falls,\s*on)\b/i;

const US_COUNTRY_NAMES = /\b(usa|u\.s\.a?\.|united states)\b/i;
const US_STATE_NAMES =
  /\b(new york|texas|california|washington|oregon|nevada|illinois|michigan|indiana|ohio|pennsylvania|new jersey|delaware|maryland|virginia|massachusetts|connecticut|arkansas|missouri|florida|georgia|arizona|colorado|utah|tennessee|kentucky)\b/i;
const US_STATE_CODES_COMMA =
  /(?:,\s*)(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC)\b/i;
const US_STATE_CODES_UPPER =
  /\b(TX|NY|CA|WA|NV|IL|MI|OH|PA|NJ|DE|MD|DC|VA|MA|CT|AR|MO|FL|GA|NC|AZ|CO|UT|TN|KY)\b/;
const US_CITIES =
  /\b(buffalo|buffalo airport|buffalo-niagara|buffalo niagara|dallas|austin|houston|new york|detroit|chicago|seattle|portland|los angeles|san francisco|san jose|las vegas|washington|boston|philadelphia|cleveland|rochester,\s*ny|syracuse)\b/i;

export function detectNorthAmericaCountry(
  name: string,
  coords?: LatLng | null
): NorthAmericaCountry {
  const text = (name || '').trim();

  if (text) {
    if (CA_PROVINCE_NAMES.test(text) || CA_PROVINCE_CODES.test(text) || CA_CITIES.test(text)) {
      return 'CA';
    }
    if (
      US_COUNTRY_NAMES.test(text) ||
      US_STATE_NAMES.test(text) ||
      US_STATE_CODES_COMMA.test(text) ||
      US_STATE_CODES_UPPER.test(text) ||
      US_CITIES.test(text)
    ) {
      return 'US';
    }
  }

  if (coords && typeof coords.lat === 'number' && typeof coords.lng === 'number') {
    const { lat, lng } = coords;
    // South of Point Pelee / Windsor latitude is US
    if (lat < 41.68) return 'US';
    // North of 49th parallel (excluding Alaska) is Canada
    if (lat >= 49.0 && lng > -130) return 'CA';

    // Niagara peninsula (West of Niagara River ~ -78.92, south shore of Lake Ontario)
    if (lat >= 42.85 && lat <= 43.35 && lng >= -80.2 && lng <= -78.92) {
      return 'CA';
    }
    // Buffalo / Western NY (east of Niagara River -78.92)
    if (lat >= 42.0 && lat <= 43.25 && lng > -78.92 && lng <= -75.0) {
      return 'US';
    }
    // Southern / Central / Eastern Ontario & Quebec corridor
    if (lat >= 42.85 && lat <= 46.9 && lng >= -82.5 && lng <= -71.0) {
      if (lat >= 43.35 || lng <= -79.2) return 'CA';
    }
    // Windsor / Essex County
    if (lat >= 42.0 && lat <= 42.45 && lng >= -83.1 && lng <= -82.3) {
      return 'CA';
    }
    // Contiguous US fallback
    if (lat < 49.0) return 'US';
  }

  return 'UNKNOWN';
}

export function detectCanadaUsBorderCrossings(
  originName: string,
  destName: string,
  originCoords: LatLng | null,
  destCoords: LatLng | null,
  tripType: TripType
): BorderCrossingInfo {
  const originCountry = detectNorthAmericaCountry(originName, originCoords);
  const destCountry = detectNorthAmericaCountry(destName, destCoords);
  const crossesBorder =
    (originCountry === 'CA' && destCountry === 'US') ||
    (originCountry === 'US' && destCountry === 'CA');

  const crossingCount = crossesBorder ? (tripType === 'two-way' ? 2 : 1) : 0;
  const minutesPerCrossing = 30;

  return {
    crossesBorder,
    crossingCount,
    minutesPerCrossing,
    totalBorderMinutes: crossingCount * minutesPerCrossing,
    originCountry,
    destCountry
  };
}
