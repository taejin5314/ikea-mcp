import { GetProductDetailsInput } from "../schemas/index.js";
import { ProductOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getProductDetails } from "../services/ikea.js";

export const getProductDetailsTool = defineTool({
  name: "get_product_details",
  title: "Get IKEA product details",
  description: "Get details for a single IKEA product by item number.",
  input: GetProductDetailsInput,
  output: ProductOutput,
  answer: (input) => getProductDetails(input.itemNo, input.countryCode, input.langCode),
});
