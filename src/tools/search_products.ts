import { SearchProductsInput } from "../schemas/index.js";
import { SearchProductsOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { projectProduct, searchProducts } from "../services/ikea.js";

export const searchProductsTool = defineTool({
  name: "search_products",
  title: "Search IKEA products",
  description:
    "Search IKEA products by keyword, and if you like, only those that one store has in stock (storeId) or in a price range. Each item has its color (designText) and size (measureText). An item's other colors and versions are in its variants, each with its own itemNo: look there for one that is not an item. IKEA lists at most six of them. numberOfVariants is how many there are: when it is higher, variants is not the full range of colors or prices, and a search with the color in the query may find another. When a salesPrice has membersOnly, only members of IKEA Family pay its amount: give regularAmount, which everyone else pays, too.",
  input: SearchProductsInput,
  output: SearchProductsOutput,
  async answer(input) {
    const page = await searchProducts(input.query, input.countryCode, input.langCode, input.size, input);
    return { total: page.total, unreadable: page.unreadable.length, items: page.products.map(projectProduct) };
  },
});
