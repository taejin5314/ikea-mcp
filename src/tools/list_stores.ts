import { ListStoresInput } from "../schemas/index.js";
import { ListStoresOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { STORES, storeLabelFor } from "../data/stores.js";
import { COUNTRY_CODES_TEXT } from "../data/countries.js";

export const listStoresTool = defineTool({
  name: "list_stores",
  title: "List IKEA stores",
  description:
    "List known IKEA store IDs and display names. Use countryCode (" + COUNTRY_CODES_TEXT + ") to filter by country, or omit to return all stores. Use the returned storeId values with the stock tools.",
  input: ListStoresInput,
  output: ListStoresOutput,
  async answer(input) {
    const records = input.countryCode
      ? STORES.filter((s) => s.countryCode === input.countryCode)
      : STORES;
    const stores = records.map((s) => ({
      storeId: s.storeId,
      storeLabel: storeLabelFor(s),
      countryCode: s.countryCode,
    }));
    return { stores };
  },
});
