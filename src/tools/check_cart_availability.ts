import { CheckCartAvailabilityInput } from "../schemas/index.js";
import { CheckCartAvailabilityOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getMultiItemStock, projectMultiItemStock } from "../services/ikea.js";
import { storeLabel } from "../data/stores.js";
import { restocksWhenShort } from "./ranking.js";

export const checkCartAvailabilityTool = defineTool({
  name: "check_cart_availability",
  title: "Check a shopping list at one store",
  description:
    "Check whether all items in a shopping list are available in sufficient quantity at a single IKEA store. inRange: false on an item means the item is not sold at that store or in that country's market; null means the upstream response carried no range information. An item that the store has too few of has restocks when IKEA expects more.",
  input: CheckCartAvailabilityInput,
  output: CheckCartAvailabilityOutput,
  async answer(input) {
    const itemNos = input.items.map((i) => i.itemNo);
    const rows = projectMultiItemStock(await getMultiItemStock(itemNos, input.storeId), itemNos);
    const items = input.items.map(({ itemNo, quantity }, i) => {
      const { quantity: inStock, inRange, eligibleForStockNotification, errors } = rows[i];
      const sufficient = inStock !== null && inStock >= quantity;
      return { itemNo, quantity, inStock, inRange, sufficient, eligibleForStockNotification, ...(sufficient ? {} : restocksWhenShort(rows[i])), errors };
    });

    return {
      storeId: input.storeId,
      storeLabel: storeLabel(input.storeId) ?? input.storeId,
      allSufficient: items.every((i) => i.sufficient),
      items,
    };
  },
});
