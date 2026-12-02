import { SAFE_ARRIVAL_SOC } from "./routeCalculator";

/**
 * How worried to be about reaching a charger with this much battery.
 * low: under 15% (red warning), tight: 15-25% (amber note), ok: above 25%.
 */
export function getArrivalMarginLevel(arrivalSoc: number): "low" | "tight" | "ok" {
  if (arrivalSoc < SAFE_ARRIVAL_SOC) return "low";
  if (arrivalSoc <= 25) return "tight";
  return "ok";
}
