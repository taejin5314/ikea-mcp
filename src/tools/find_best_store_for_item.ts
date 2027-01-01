import { FindBestStoreInput } from "../schemas/index.js";
import { FindBestStoreOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getStockAtStores, projectStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";
import { resolveTargets } from "./targets.js";
import { leftOutStore, restocksWhenShort, stockVerdict } from "./ranking.js";
import { COUNTRY_CODES_TEXT } from "../data/countries.js";

export const findBestStoreForItemTool = defineTool({
  name: "find_best_store_for_item",
  title: "Find the best store for an item",
  description:
    "Find the stores that have an item in stock. Each call needs near, countryCode or storeIds: item numbers differ by country, so it never searches every store. " +
    "Returns { stores, searched, leftOut }: up to maxResults stores sorted by quantity descending, or nearest first when `near` is given; how many stores it asked; " +
    "and every asked store it did not rank, with the reason (unknown_store, not_stocked, store_error, not_sold_here, no_quantity, below_min_quantity), and with restocks when IKEA expects more there: say when. " +
    "countryCode is one of " + COUNTRY_CODES_TEXT + ". Explicit storeIds take precedence over near and countryCode.",
  input: FindBestStoreInput,
  output: FindBestStoreOutput,
  async answer(input, cancelled) {
    const { storeIds: targetIds, distances, wholeCountry } = resolveTargets(input);

    const results = (await getStockAtStores([input.itemNo], targetIds, cancelled, wholeCountry)).map(({ storeId, response }) => {
      const stock = projectStock(response);
      return { storeId, stock, verdict: stockVerdict(stock, input.minQuantity) };
    });

    const leftOut = results.flatMap((r) => (r.verdict === "ranked" ? [] : [{ ...leftOutStore(r.storeId, r.verdict, distances), ...restocksWhenShort(r.stock) }]));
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

    return { stores, searched: targetIds.length, leftOut };
  },
});
