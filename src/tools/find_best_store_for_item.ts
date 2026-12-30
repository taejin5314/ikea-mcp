import { FindBestStoreInput } from "../schemas/index.js";
import { getStoreStock, projectStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";
import { resolveTargets } from "./targets.js";
import { leftOutStore, stockVerdict, type Ranking } from "./ranking.js";
import { pMap } from "../utils/http.js";
import { COUNTRY_CODES, COUNTRY_CODES_TEXT } from "../data/countries.js";

export const findBestStoreForItemTool = {
  name: "find_best_store_for_item",
  description:
    "Find the stores that have an item in stock. Each call needs near, countryCode or storeIds: item numbers differ by country, so it never searches every store. " +
    "Returns { stores, searched, leftOut }: up to maxResults stores sorted by quantity descending, or nearest first when `near` is given; how many stores it asked; " +
    "and every asked store it did not rank, with the reason (unknown_store, not_stocked, store_error, not_sold_here, no_quantity, below_min_quantity). " +
    "countryCode is one of " + COUNTRY_CODES_TEXT + ". Explicit storeIds take precedence over near and countryCode.",
  inputSchema: {
    type: "object" as const,
    properties: {
      itemNo: { type: "string" },
      storeIds: { type: "array", items: { type: "string" }, description: "Search exactly these stores. One of near, countryCode or storeIds is required." },
      maxResults: { type: "number", default: 3 },
      countryCode: { type: "string", enum: [...COUNTRY_CODES], description: "Search every store in this country, or with near, only its stores. One of near, countryCode or storeIds is required." },
      near: {
        type: "object",
        description: "Search only the stores closest to this point (the user's city or address). Use this instead of countryCode when you know where the user is. One of near, countryCode or storeIds is required.",
        properties: { latitude: { type: "number" }, longitude: { type: "number" } },
        required: ["latitude", "longitude"],
      },
      nearestStores: { type: "number", default: 5, description: "With near: how many of the closest stores to search (1–20)." },
      maxDistanceKm: { type: "number", description: "Leave out stores farther than this." },
      minQuantity: { type: "number" },
    },
    required: ["itemNo"],
  },
  async handler(rawInput: unknown) {
    const input = FindBestStoreInput.parse(rawInput);
    const { storeIds: targetIds, distances } = resolveTargets(input);

    const results = await pMap(
      targetIds,
      async (storeId) => {
        const data = await getStoreStock(input.itemNo, storeId, "us");
        const stock = projectStock(data);
        return { storeId, stock, verdict: stockVerdict(stock, input.minQuantity) };
      },
      10
    );

    const leftOut = results.flatMap((r) => (r.verdict === "ranked" ? [] : [leftOutStore(r.storeId, r.verdict, distances)]));
    const stores = results
      .filter((r) => r.verdict === "ranked")
      .sort((a, b) => {
        // With `near`, any store that has the item is good enough, so the closest comes first.
        const closer = (distances.get(a.storeId) ?? 0) - (distances.get(b.storeId) ?? 0);
        if (closer !== 0) return closer;
        const diff = (b.stock.quantity ?? 0) - (a.stock.quantity ?? 0);
        return diff !== 0 ? diff : a.storeId.localeCompare(b.storeId);
      })
      .slice(0, input.maxResults)
      .map(({ storeId, stock }) => ({
        storeId,
        storeLabel: storeLabel(storeId) ?? storeId,
        availableForCashCarry: stock.availableForCashCarry,
        quantity: stock.quantity,
        messageType: stock.messageType,
        ...(distances.has(storeId) ? { distanceKm: distances.get(storeId) } : {}),
      }));

    const answer: Ranking<(typeof stores)[number]> = { stores, searched: targetIds.length, leftOut };
    return { content: [{ type: "text" as const, text: JSON.stringify(answer, null, 2) }] };
  },
};
