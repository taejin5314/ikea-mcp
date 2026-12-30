import { GetProductDetailsInput } from "../schemas/index.js";
import { COUNTRY_CODES, DEFAULT_LANG_TEXT } from "../data/countries.js";
import { getProductDetails } from "../services/ikea.js";

export const getProductDetailsTool = {
  name: "get_product_details",
  description: "Get details for a single IKEA product by item number.",
  inputSchema: {
    type: "object" as const,
    properties: {
      itemNo: { type: "string" },
      countryCode: { type: "string", default: "US", description: "Two-letter country code of the IKEA market to price and localise the product in, e.g. " + COUNTRY_CODES.join(", ") + "." },
      langCode: { type: "string", description: "Two-letter language code. Defaults to the country's language: " + DEFAULT_LANG_TEXT + "." },
    },
    required: ["itemNo"],
  },
  async handler(rawInput: unknown) {
    const input = GetProductDetailsInput.parse(rawInput);
    const output = await getProductDetails(input.itemNo, input.countryCode, input.langCode);
    return { content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }] };
  },
};
