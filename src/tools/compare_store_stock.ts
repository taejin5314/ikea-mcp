import { CompareStoreStockInput } from "../schemas/index.js";
import { getStoreStock, projectStock } from "../services/ikea.js";
import { storeLabel, storeIdsByCountry } from "../data/stores.js";
import { pMap } from "../utils/http.js";
import { COUNTRY_CODES, COUNTRY_CODES_TEXT, type CountryCode } from "../data/countries.js";

export const compareStoreStockTool = {
  name: "compare_store_stock",
  description:
    "Compare cash-and-carry stock for an item across multiple IKEA stores. Provide explicit storeIds, or use countryCode (" + COUNTRY_CODES_TEXT + ") to compare all catalog stores for that country. inRange: false on a row means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department).",
  inputSchema: {
    type: "object" as const,
    properties: {
      itemNo: { type: "string" },
      storeIds: { type: "array", items: { type: "string" }, minItems: 2 },
      countryCode: { type: "string", enum: [...COUNTRY_CODES] },
      sortBy: { type: "string", enum: ["quantity", "storeId"] },
    },
    required: ["itemNo"],
  },
  async handler(rawInput: unknown) {
    const input = CompareStoreStockInput.parse(rawInput);
    const targetIds = input.storeIds
      ?? storeIdsByCountry(input.countryCode as CountryCode);
    const apiCountry = input.countryCode?.toLowerCase() ?? "us";
    const results = await pMap(
      targetIds,
      (storeId) =>
        getStoreStock(input.itemNo, storeId, apiCountry).then((data) => ({
          storeId,
          storeLabel: storeLabel(storeId) ?? storeId,
          ...projectStock(data),
        })),
      10
    );
    if (input.sortBy === "quantity") {
      results.sort((a, b) => {
        const diff = (b.quantity ?? -Infinity) - (a.quantity ?? -Infinity);
        return diff !== 0 ? diff : a.storeId.localeCompare(b.storeId);
      });
    } else if (input.sortBy === "storeId") {
      results.sort((a, b) => a.storeId.localeCompare(b.storeId));
    }
    return { content: [{ type: "text" as const, text: JSON.stringify(results, null, 2) }] };
  },
};
