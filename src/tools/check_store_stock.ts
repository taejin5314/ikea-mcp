import { CheckStoreStockInput } from "../schemas/index.js";
import { CheckStoreStockOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getMultiItemStock, projectStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";

export const checkStoreStockTool = defineTool({
  name: "check_store_stock",
  title: "Check stock at one store",
  description: "Check cash-and-carry stock availability for an item at a specific IKEA store. For several items or stores, check_multi_item_stock and compare_store_stock take them in one call. inRange: false means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department). A set, such as a bed with its slats, has parts instead: the place of each part to pick up.",
  input: CheckStoreStockInput,
  output: CheckStoreStockOutput,
  async answer(input) {
    return {
      storeId: input.storeId,
      storeLabel: storeLabel(input.storeId) ?? input.storeId,
      ...projectStock(await getMultiItemStock([input.itemNo], input.storeId)),
    };
  },
});
