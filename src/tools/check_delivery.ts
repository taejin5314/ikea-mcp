import { CheckDeliveryInput } from "../schemas/index.js";
import { CheckDeliveryOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getDelivery } from "../services/ikea.js";

export const checkDeliveryTool = defineTool({
  name: "check_delivery",
  title: "Check home delivery in a country",
  description:
    "Check whether IKEA delivers items to homes in a country, and whether a customer can order them online and collect them. It is IKEA's answer for the country as a whole: the address, the day and the cost are only on the product's page (pipUrl in search_products). For what a store has on its shelves, use the stock tools.",
  input: CheckDeliveryInput,
  output: CheckDeliveryOutput,
  async answer(input) {
    return { countryCode: input.countryCode, items: await getDelivery(input.itemNos, input.countryCode) };
  },
});
