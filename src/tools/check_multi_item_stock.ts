import { CheckMultiItemStockInput } from "../schemas/index.js";
import { getMultiItemStock, projectMultiItemStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";

export const checkMultiItemStockTool = {
  name: "check_multi_item_stock",
  description:
    "Check cash-and-carry stock for multiple items at a single IKEA store. inRange: false on a row means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. restocks says when IKEA expects more at the store, and salesLocations says where in the store to pick the item up (aisle and bin, or department).",
  inputSchema: {
    type: "object" as const,
    properties: {
      storeId: { type: "string" },
      itemNos: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20 },
    },
    required: ["storeId", "itemNos"],
  },
  async handler(rawInput: unknown) {
    const input = CheckMultiItemStockInput.parse(rawInput);
    const result = await getMultiItemStock(input.itemNos, input.storeId);
    const rows = projectMultiItemStock(result, input.itemNos).map((row) => ({
      itemNo: row.itemNo,
      storeId: input.storeId,
      storeLabel: storeLabel(input.storeId) ?? input.storeId,
      availableForCashCarry: row.availableForCashCarry,
      inRange: row.inRange,
      quantity: row.quantity,
      messageType: row.messageType,
      eligibleForStockNotification: row.eligibleForStockNotification,
      restocks: row.restocks,
      salesLocations: row.salesLocations,
      errors: row.errors,
    }));
    return { content: [{ type: "text" as const, text: JSON.stringify(rows, null, 2) }] };
  },
};
