import { FindNearbyStoresInput } from "../schemas/index.js";
import { FindNearbyStoresOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { nearestStores } from "../data/geo.js";
import { storeLabel } from "../data/stores.js";

export const findNearbyStoresTool = defineTool({
  name: "find_nearby_stores",
  title: "Find IKEA stores near a place",
  description:
    "Find the IKEA stores closest to a place. Pass the latitude and longitude of the user's city or address (an approximate city-centre coordinate is fine). Returns stores nearest first with the straight-line distance in km. Use the returned storeId values with the stock tools, or pass the same coordinates as `near` to find_best_store_for_item / find_best_store_for_cart.",
  input: FindNearbyStoresInput,
  output: FindNearbyStoresOutput,
  async answer(input) {
    const stores = nearestStores(
      { lat: input.latitude, lon: input.longitude },
      { countryCode: input.countryCode, limit: input.maxResults, maxDistanceKm: input.maxDistanceKm }
    ).map((s) => ({
      storeId: s.storeId,
      storeLabel: storeLabel(s.storeId) ?? s.storeId,
      countryCode: s.countryCode,
      distanceKm: s.distanceKm,
    }));
    return { stores };
  },
});
