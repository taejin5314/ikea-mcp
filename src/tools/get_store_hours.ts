import { GetStoreHoursInput } from "../schemas/index.js";
import { GetStoreHoursOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getStoreHours } from "../services/ikea.js";
import { storeCountry, storeLabel } from "../data/stores.js";

export const getStoreHoursTool = defineTool({
  name: "get_store_hours",
  title: "Get the opening hours of stores",
  description:
    "Get when IKEA stores are open, day by day from today, with their holidays and special hours, and their addresses. Call it before you send someone to a store: the stock tools also answer for a store that is closed today.",
  input: GetStoreHoursInput,
  output: GetStoreHoursOutput,
  async answer(input) {
    const asked = input.storeIds.map((storeId) => ({ storeId, countryCode: storeCountry(storeId)! }));
    const hours = await getStoreHours(asked, input.days);
    return { stores: input.storeIds.map((storeId, i) => ({ storeId, storeLabel: storeLabel(storeId)!, ...hours[i] })) };
  },
});
