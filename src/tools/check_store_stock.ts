import { CheckStoreStockInput, advertisedSchema } from "../schemas/index.js";
import { getMultiItemStock, projectStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";

export const checkStoreStockTool = {
  name: "check_store_stock",
  description: "Check cash-and-carry stock availability for an item at a specific IKEA store. inRange: false means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department).",
  inputSchema: advertisedSchema(CheckStoreStockInput),
  async handler(rawInput: unknown) {
    const input = CheckStoreStockInput.parse(rawInput);
    const result = await getMultiItemStock([input.itemNo], input.storeId);
    const output = {
      storeId: input.storeId,
      storeLabel: storeLabel(input.storeId) ?? input.storeId,
      ...projectStock(result),
    };
    return { content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }] };
  },
};
