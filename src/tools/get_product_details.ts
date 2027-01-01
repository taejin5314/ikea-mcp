import { GetProductDetailsInput } from "../schemas/index.js";
import { ProductOutput } from "../schemas/outputs.js";
import { defineTool } from "./tool.js";
import { getProductDetails } from "../services/ikea.js";

export const getProductDetailsTool = defineTool({
  name: "get_product_details",
  title: "Get IKEA product details",
  description: "Get the price, color, size, rating, picture and link of one IKEA product by its item number, and its other colors and versions. When a salesPrice has membersOnly, only members of IKEA Family pay its amount: give regularAmount, which everyone else pays, too.",
  input: GetProductDetailsInput,
  output: ProductOutput,
  answer: (input) => getProductDetails(input.itemNo, input.countryCode, input.langCode),
});
