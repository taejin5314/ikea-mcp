import { createRequire } from "node:module";
import { Server } from "@modelcontextprotocol/server";

import { searchProductsTool } from "./tools/search_products.js";
import { checkStoreStockTool } from "./tools/check_store_stock.js";
import { compareStoreStockTool } from "./tools/compare_store_stock.js";
import { findBestStoreForItemTool } from "./tools/find_best_store_for_item.js";
import { getProductDetailsTool } from "./tools/get_product_details.js";
import { checkMultiItemStockTool } from "./tools/check_multi_item_stock.js";
import { listStoresTool } from "./tools/list_stores.js";
import { checkCartAvailabilityTool } from "./tools/check_cart_availability.js";
import { findBestStoreForCartTool } from "./tools/find_best_store_for_cart.js";
import { findNearbyStoresTool } from "./tools/find_nearby_stores.js";
import { toToolError } from "./utils/errors.js";

// The version the server reports is the package version, read from package.json next to dist/ (or src/ in dev).
const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

const tools = [listStoresTool, findNearbyStoresTool, searchProductsTool, checkStoreStockTool, compareStoreStockTool, findBestStoreForItemTool, getProductDetailsTool, checkMultiItemStockTool, checkCartAvailabilityTool, findBestStoreForCartTool];

// Every tool only reads. All but the two catalog tools call the live IKEA API, so their answers can change between calls.
const CATALOG_ONLY = new Set(["list_stores", "find_nearby_stores"]);
const TITLES: Record<string, string> = {
  list_stores: "List IKEA stores",
  find_nearby_stores: "Find IKEA stores near a place",
  search_products: "Search IKEA products",
  get_product_details: "Get IKEA product details",
  check_store_stock: "Check stock at one store",
  check_multi_item_stock: "Check several items at one store",
  compare_store_stock: "Compare stock across stores",
  find_best_store_for_item: "Find the best store for an item",
  check_cart_availability: "Check a shopping list at one store",
  find_best_store_for_cart: "Find the best store for a shopping list",
};

export function listTools() {
  return tools.map(({ name, description, inputSchema, outputSchema }) => ({
    name,
    description,
    inputSchema,
    outputSchema,
    annotations: {
      title: TITLES[name],
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: !CATALOG_ONLY.has(name),
    },
  }));
}

/**
 * Runs one tool. An unknown tool name is a protocol error; anything a known tool throws (bad input, an upstream
 * failure) comes back as a tool result with isError set, so the model can read it and correct the call.
 */
export async function callTool(name: string, args: unknown) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) {
    throw new Error(`Unknown tool: ${name}`);
  }
  try {
    const answer = await tool.handler(args);
    return { content: [{ type: "text" as const, text: JSON.stringify(answer) }], structuredContent: answer };
  } catch (err) {
    return toToolError(name, err);
  }
}

export function createServer(): Server {
  const server = new Server(
    { name: "ikea-mcp", version },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler("tools/list", async () => ({ tools: listTools() }));

  server.setRequestHandler("tools/call", async (req) => {
    const result = await callTool(req.params.name, req.params.arguments);
    // Before 2026-07-28, structuredContent could only be an object. For those clients this makes a list { result: [...] }.
    return server.projectCallToolResult(result, undefined);
  });

  return server;
}
