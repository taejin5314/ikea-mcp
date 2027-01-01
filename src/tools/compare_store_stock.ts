import { CompareStoreStockInput } from "../schemas/index.js";
import { CompareStoreStockOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getStockAtStores, projectStock } from "../services/ikea.js";
import { storeLabel, storeIdsByCountry } from "../data/stores.js";
import { COUNTRY_CODES_TEXT, type CountryCode } from "../data/countries.js";

export const compareStoreStockTool = defineTool({
  name: "compare_store_stock",
  title: "Compare stock across stores",
  description:
    "Compare cash-and-carry stock for an item across multiple IKEA stores. Provide explicit storeIds, or use countryCode (" + COUNTRY_CODES_TEXT + ") to compare all catalog stores for that country. inRange: false on a row means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department). A set, such as a bed with its slats, has parts instead: the place of each part to pick up.",
  input: CompareStoreStockInput,
  output: CompareStoreStockOutput,
  async answer(input, cancelled) {
    const wholeCountry = input.storeIds ? undefined : (input.countryCode as CountryCode);
    const targetIds = input.storeIds ?? storeIdsByCountry(input.countryCode as CountryCode);
    const results = (await getStockAtStores([input.itemNo], targetIds, cancelled, wholeCountry)).map(({ storeId, response }) => ({
      storeId,
      storeLabel: storeLabel(storeId) ?? storeId,
      ...projectStock(response),
    }));
    if (input.sortBy === "quantity") {
      results.sort((a, b) => {
        const diff = (b.quantity ?? -Infinity) - (a.quantity ?? -Infinity);
        return diff !== 0 ? diff : a.storeId.localeCompare(b.storeId);
      });
    } else if (input.sortBy === "storeId") {
      results.sort((a, b) => a.storeId.localeCompare(b.storeId));
    }
    return results;
  },
});
