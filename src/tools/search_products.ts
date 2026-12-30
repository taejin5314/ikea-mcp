import { SearchProductsInput, advertisedSchema } from "../schemas/index.js";
import { projectProduct, searchProducts } from "../services/ikea.js";

export const searchProductsTool = {
  name: "search_products",
  description:
    "Search IKEA products by keyword. Each item has its color (designText) and size (measureText). An item's other colors and versions are in its variants, each with its own itemNo: look there for one that is not an item. IKEA lists at most six of them. numberOfVariants is how many there are: when it is higher, variants is not the full range of colors or prices, and a search with the color in the query may find another.",
  inputSchema: advertisedSchema(SearchProductsInput),
  async handler(rawInput: unknown) {
    const input = SearchProductsInput.parse(rawInput);
    const page = await searchProducts(input.query, input.countryCode, input.langCode, input.size);
    const output = { total: page.total, unreadable: page.unreadable.length, items: page.products.map(projectProduct) };
    return { content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }] };
  },
};
