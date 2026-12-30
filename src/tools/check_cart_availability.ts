import { CheckCartAvailabilityInput, advertisedSchema } from "../schemas/index.js";
import { getMultiItemStock, projectMultiItemStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";

export const checkCartAvailabilityTool = {
  name: "check_cart_availability",
  description:
    "Check whether all items in a shopping list are available in sufficient quantity at a single IKEA store. inRange: false on an item means the item is not sold at that store or in that country's market; null means the upstream response carried no range information.",
  inputSchema: advertisedSchema(CheckCartAvailabilityInput),
  async handler(rawInput: unknown) {
    const input = CheckCartAvailabilityInput.parse(rawInput);
    const itemNos = input.items.map((i) => i.itemNo);
    const rows = projectMultiItemStock(await getMultiItemStock(itemNos, input.storeId), itemNos);
    const items = input.items.map(({ itemNo, quantity }, i) => {
      const { quantity: inStock, inRange, eligibleForStockNotification, errors } = rows[i];
      const sufficient = inStock !== null && inStock >= quantity;
      return { itemNo, quantity, inStock, inRange, sufficient, eligibleForStockNotification, errors };
    });

    const allSufficient = items.every((i) => i.sufficient);

    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          storeId: input.storeId,
          storeLabel: storeLabel(input.storeId) ?? input.storeId,
          allSufficient,
          items,
        }, null, 2),
      }],
    };
  },
};
