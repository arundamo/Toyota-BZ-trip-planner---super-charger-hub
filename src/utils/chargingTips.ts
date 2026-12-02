import { DistanceUnit, VehicleSpecs, WeatherAdjustmentConfig } from '../types';
import { RouteChargeSummary } from './routeCalculator';
import { formatDistance } from './unitConverter';
import { BorderCrossingInfo } from './borderUtils';
import { getWeatherAdjustmentDetails, getDrivingModeLabel } from '../data/toyotaModels';

export function buildFallbackChargingTips(params: {
  origin: string;
  destination: string;
  routeSummary: RouteChargeSummary;
  specs: VehicleSpecs;
  distanceUnit: DistanceUnit;
  borderInfo: BorderCrossingInfo;
  weatherAdjustment?: WeatherAdjustmentConfig;
}): string {
  const {
    routeSummary,
    specs,
    distanceUnit,
    borderInfo,
    weatherAdjustment
  } = params;

  const usableKwh = specs.usableCapacityKwh || specs.batteryCapacityKwh;
  const distStr = formatDistance(routeSummary.totalDistanceMiles, distanceUnit);
  const finalSoc =
    routeSummary.tripType === 'two-way'
      ? (routeSummary.returnArrivalSoc ?? routeSummary.destinationArrivalSoc)
      : routeSummary.destinationArrivalSoc;

  const weatherDetails = getWeatherAdjustmentDetails(weatherAdjustment, specs.weatherCondition);
  const usingCarEstimate = Boolean(
    routeSummary.usingCarRangeEstimate && routeSummary.carRangeConsumptionKwhPer100Km
  );
  const carDrivingLabel = routeSummary.carRangeDrivingMode
    ? getDrivingModeLabel(routeSummary.carRangeDrivingMode)
    : 'Mixed (+5%)';
  const sentences: string[] = [];

  const gaps = routeSummary.chargerGaps || [];
  if (gaps.length > 0) {
    const g = gaps[0];
    const from = g.fromLabel === 'Start' ? params.origin : g.fromLabel;
    const to = g.toLabel === 'Destination' ? params.destination : g.toLabel;
    sentences.push(
      `Warning: there's no compatible Supercharger within your range between ${from} and ${to} (${formatDistance(g.lengthMiles, distanceUnit)}), so plan a higher charge before it or use a CCS or Level 2 charger on that stretch.`
    );
  }

  if (gaps.length > 0) {
    // The gap warning above already explains the problem; don't claim the trip works.
  } else if (routeSummary.stops.length === 0) {
    sentences.push(
      `Your Toyota ${specs.model} (${specs.batteryCapacityKwh} kWh / ${usableKwh} kWh usable) can cover this ${distStr} trip with 0 charging stops and finish at ${finalSoc}%.`
    );
  } else if (routeSummary.stops.length === 1) {
    const s0 = routeSummary.stops[0];
    sentences.push(
      `For this ${distStr} trip in your Toyota ${specs.model} (${specs.batteryCapacityKwh} kWh / ${usableKwh} kWh usable), stop at ${s0.station.name} (arrive ${s0.arrivalSoc}%, charge to ${s0.targetDepartureSoc}% in ${s0.estimatedChargeMinutes} min) to finish at ${finalSoc}%.`
    );
  } else {
    const s0 = routeSummary.stops[0];
    sentences.push(
      `For this ${distStr} trip in your Toyota ${specs.model} (${specs.batteryCapacityKwh} kWh / ${usableKwh} kWh usable), plan ${routeSummary.stops.length} charging stops totaling ${routeSummary.totalChargeMinutes} min, starting at ${s0.station.name} (${s0.arrivalSoc}% to ${s0.targetDepartureSoc}% in ${s0.estimatedChargeMinutes} min), to finish at ${finalSoc}%.`
    );
  }

  if (routeSummary.stops.length > 0) {
    const firstStop = routeSummary.stops[0];
    const cappedKw = Math.min(firstStop.station.speedKw, specs.maxChargeRateKw);
    if (usingCarEstimate && borderInfo.crossesBorder) {
      sentences.push(
        `Precondition before ${firstStop.station.name} for speeds up to ${cappedKw} kW${firstStop.station.plugAndCharge ? ' (Plug and Charge)' : ' (Tesla app)'}, and allow ~30 min per Canada–US border crossing.`
      );
    } else {
      sentences.push(
        `Precondition the battery before arriving at ${firstStop.station.name} for peak DC speeds up to ${cappedKw} kW${firstStop.station.plugAndCharge ? ' using Plug and Charge' : ' via the Tesla app'}.`
      );
    }
  } else if (routeSummary.homeChargingActive) {
    sentences.push(
      `You'll get home at ${finalSoc}% without needing a public charging stop, so you can plug in at home.`
    );
  } else if (routeSummary.tripType === 'one-way' && routeSummary.hasDestinationCharging) {
    sentences.push(
      `You'll arrive at ${finalSoc}% without needing a public charging stop, so you can charge at your destination.`
    );
  } else if (!usingCarEstimate && weatherDetails.isActive) {
    sentences.push(
      `Cold-weather adjustment (+${weatherDetails.consumptionIncreasePercent}% consumption) is factored into your arrival estimate, so preheating while plugged in helps preserve range.`
    );
  } else if (!usingCarEstimate) {
    sentences.push(
      `Keep highway speeds steady to match the ${finalSoc}% arrival estimate without needing a detour.`
    );
  }

  if (usingCarEstimate) {
    sentences.push(
      `Energy use is based on your car's range estimate (${routeSummary.carRangeConsumptionKwhPer100Km} kWh/100km, ${carDrivingLabel}) without extra weather adjustment.`
    );
  } else if (borderInfo.crossesBorder && weatherDetails.isActive) {
    sentences.push(
      `Allow about 30 min per Canada–US border crossing (wait times vary) and account for +${weatherDetails.consumptionIncreasePercent}% cold-weather consumption.`
    );
  } else if (borderInfo.crossesBorder) {
    sentences.push(
      `Plan for about 30 min per Canada–US border crossing, as bridge and customs wait times vary.`
    );
  } else if (weatherDetails.isActive && routeSummary.stops.length > 0) {
    sentences.push(
      `Winter adjustment (+${weatherDetails.consumptionIncreasePercent}% consumption) is included; preheating the cabin before departure reduces early battery draw.`
    );
  }

  return sentences.slice(0, 3).join(' ');
}
