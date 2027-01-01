import { CheckMultiItemStockInput } from "../schemas/index.js";
import { CheckMultiItemStockOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getMultiItemStock, projectMultiItemStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";

export const checkMultiItemStockTool = defineTool({
  name: "check_multi_item_stock",
  title: "Check several items at one store",
  description:
    "Check cash-and-carry stock for multiple items at a single IKEA store. inRange: false on a row means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department). A set, such as a bed with its slats, has parts instead: the place of each part to pick up.",
  input: CheckMultiItemStockInput,
  output: CheckMultiItemStockOutput,
  async answer(input) {
    const result = await getMultiItemStock(input.itemNos, input.storeId);
    return projectMultiItemStock(result, input.itemNos).map(({ itemNo, ...stock }) => ({
      itemNo,
      storeId: input.storeId,
      storeLabel: storeLabel(input.storeId) ?? input.storeId,
      ...stock,
    }));
  },
});
