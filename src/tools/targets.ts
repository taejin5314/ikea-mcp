import { nearestStores } from "../data/geo.js";
import { storeIdsByCountry } from "../data/stores.js";
import type { CountryCode } from "../data/countries.js";
import type { Place } from "../schemas/index.js";

export type TargetInput = Place & {
  nearestStores: number;
  maxDistanceKm?: number;
};

export interface Targets {
  storeIds: string[];
  /** storeId → straight-line km from `near`; empty when `near` was not used. */
  distances: Map<string, number>;
  /** Set when storeIds are all the stores of this country. */
  wholeCountry?: CountryCode;
}

/**
 * The stores a ranking tool should search. Explicit storeIds win; then the stores closest to `near`
 * (within countryCode when both are given; with `near`, `maxDistanceKm` leaves out stores farther than that,
 * and it is ignored with explicit storeIds); then every store in countryCode.
 */
export function resolveTargets(input: TargetInput): Targets {
  if (input.storeIds) return { storeIds: input.storeIds, distances: new Map() };
  if (input.near) {
    const nearest = nearestStores(
      { lat: input.near.latitude, lon: input.near.longitude },
      { countryCode: input.countryCode, limit: input.nearestStores, maxDistanceKm: input.maxDistanceKm }
    );
    return { storeIds: nearest.map((s) => s.storeId), distances: new Map(nearest.map((s) => [s.storeId, s.distanceKm])) };
  }
  return { storeIds: storeIdsByCountry(input.countryCode), distances: new Map(), wholeCountry: input.countryCode };
}
