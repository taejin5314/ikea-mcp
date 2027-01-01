import { FindBestStoreForCartInput } from "../schemas/index.js";
import { FindBestStoreForCartOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getStockAtStores, projectMultiItemStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";
import { resolveTargets } from "./targets.js";
import { leftOutStore, restocksWhenShort, stockVerdict } from "./ranking.js";
import { COUNTRY_CODES_TEXT } from "../data/countries.js";

export const findBestStoreForCartTool = defineTool({
  name: "find_best_store_for_cart",
  title: "Find the best store for a shopping list",
  description:
    "Find the best store to buy multiple items in one trip. Each call needs near, countryCode or storeIds: item numbers differ by country, so it never searches every store. " +
    "Ranks stores by how many cart items are available in sufficient quantity, then by distance when `near` is given, then by total in-stock sum. " +
    "Returns { stores, searched, leftOut }: up to maxResults ranked stores, how many stores it asked, and every asked store it did not rank, with the reason (unknown_store or store_error). An item that a store has too few of has restocks when IKEA expects more there. " +
    "countryCode is one of " + COUNTRY_CODES_TEXT + ". Explicit storeIds take precedence over near and countryCode.",
  input: FindBestStoreForCartInput,
  output: FindBestStoreForCartOutput,
  async answer(input, cancelled) {
    const { storeIds: targetIds, distances, wholeCountry } = resolveTargets(input);
    const itemNos = input.items.map((i) => i.itemNo);

    const storeResults = (await getStockAtStores(itemNos, targetIds, cancelled, wholeCountry)).map(({ storeId, response }) => {
      const projected = projectMultiItemStock(response, itemNos);
      // An error about the store comes back on every item.
      const storeFailure = (["unknown_store", "store_error"] as const).find((reason) => projected.every((p) => stockVerdict(p) === reason));
      return { storeId, projected, storeFailure };
    });

    const leftOut = storeResults.flatMap((r) => (r.storeFailure ? [leftOutStore(r.storeId, r.storeFailure, distances)] : []));
    const scored = storeResults
      .filter((r) => !r.storeFailure)
      .map(({ storeId, projected }) => {
        const items = input.items.map((item, i) => {
          const p = projected[i];
          const inStock = p.quantity;
          const sufficient = inStock !== null && inStock >= item.quantity;
          return {
            itemNo: item.itemNo,
            quantity: item.quantity,
            inStock,
            sufficient,
            ...(sufficient ? {} : restocksWhenShort(p)),
          };
        });
        const fulfilledCount = items.filter((i) => i.sufficient).length;
        const totalStock = items.reduce((sum, i) => sum + (i.inStock ?? 0), 0);
        return { storeId, fulfilledCount, totalStock, items };
      });

    scored.sort((a, b) => {
      const fc = b.fulfilledCount - a.fulfilledCount;
      if (fc !== 0) return fc;
      // With `near`, among stores that fill the cart equally well the closest comes first.
      const closer = (distances.get(a.storeId) ?? 0) - (distances.get(b.storeId) ?? 0);
      if (closer !== 0) return closer;
      const ts = b.totalStock - a.totalStock;
      if (ts !== 0) return ts;
      return a.storeId.localeCompare(b.storeId);
    });

    const stores = scored.slice(0, input.maxResults).map(({ storeId, fulfilledCount, totalStock: _ts, items }) => ({
      storeId,
      storeLabel: storeLabel(storeId) ?? storeId,
      allSufficient: fulfilledCount === input.items.length,
      fulfilledCount,
      totalCount: input.items.length,
      ...(distances.has(storeId) ? { distanceKm: distances.get(storeId) } : {}),
      items,
    }));

    return { stores, searched: targetIds.length, leftOut };
  },
});
