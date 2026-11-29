/**
 * Formats a full geocoder display name into a short, readable place label
 * for recent trip chips and timeline endpoints (e.g. "Buffalo Airport", "Guelph").
 */
export function formatShortPlaceName(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Unwrap "Current Location (...)"
  const currentLocMatch = text.match(/^current location\s*\((.+)\)$/i);
  if (currentLocMatch) {
    const inner = currentLocMatch[1].trim();
    if (/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(inner)) {
      return 'Current location';
    }
    text = inner;
  }

  // Strip parenthetical address suffixes like "Tesla Supercharger - X (address)"
  text = text.replace(/\s*\([^)]*\)\s*$/, '').trim();

  const parts = text.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return text;

  let first = parts[0];

  // If first part is a street number + street name, keep city as context
  if (/^\d+\s+/.test(first) && parts.length > 1) {
    return `${first}, ${parts[1]}`;
  }

  // Simplify "Buffalo Niagara International Airport" -> "Buffalo Airport" or "X International Airport" -> "X Airport"
  if (/buffalo\s+niagara\s+international\s+airport/i.test(first)) {
    return 'Buffalo Airport';
  }
  first = first.replace(/\s+International\s+Airport\b/i, ' Airport');

  return first;
}
