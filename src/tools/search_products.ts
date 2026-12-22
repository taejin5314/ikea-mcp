import { SearchProductsInput } from "../schemas/index.js";
import { COUNTRY_CODES, DEFAULT_LANG_TEXT } from "../data/countries.js";
import { projectProduct, searchProducts, type SearchResponse } from "../services/ikea.js";

export const searchProductsTool = {
  name: "search_products",
  description:
    "Search IKEA products by keyword. Each item has its color (designText) and size (measureText). An item's other colors and versions are in its variants, each with its own itemNo: look there for one that is not an item. IKEA lists at most six of them. numberOfVariants is how many there are: when it is higher, variants is not the full range of colors or prices, and a search with the color in the query may find another.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      countryCode: { type: "string", default: "US", description: "Two-letter country code of the IKEA market to search, e.g. " + COUNTRY_CODES.join(", ") + "." },
      langCode: { type: "string", description: "Two-letter language code. Defaults to the country's language: " + DEFAULT_LANG_TEXT + "." },
      size: { type: "number", default: 10 },
    },
    required: ["query"],
  },
  async handler(rawInput: unknown) {
    const input = SearchProductsInput.parse(rawInput);
    const result: SearchResponse = await searchProducts(
      input.query,
      input.countryCode,
      input.langCode,
      input.size
    );
    const main = result.searchResultPage.products.main;
    const output = {
      total: main.max,
      items: main.items.filter((i) => i.product != null).map((i) => projectProduct(i.product)),
    };
    return { content: [{ type: "text", text: JSON.stringify(output, null, 2) }] };
  },
};
