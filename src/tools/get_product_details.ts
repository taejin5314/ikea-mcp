import { GetProductDetailsInput, advertisedSchema } from "../schemas/index.js";
import { getProductDetails } from "../services/ikea.js";

export const getProductDetailsTool = {
  name: "get_product_details",
  description: "Get details for a single IKEA product by item number.",
  inputSchema: advertisedSchema(GetProductDetailsInput),
  async handler(rawInput: unknown) {
    const input = GetProductDetailsInput.parse(rawInput);
    const output = await getProductDetails(input.itemNo, input.countryCode, input.langCode);
    return { content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }] };
  },
};
