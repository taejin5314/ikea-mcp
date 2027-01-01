import { createRequire } from "node:module";
import { ProtocolError, ProtocolErrorCode, Server } from "@modelcontextprotocol/server";

import { searchProductsTool } from "./tools/search_products.js";
import { getStoreHoursTool } from "./tools/get_store_hours.js";
import { checkStoreStockTool } from "./tools/check_store_stock.js";
import { compareStoreStockTool } from "./tools/compare_store_stock.js";
import { findBestStoreForItemTool } from "./tools/find_best_store_for_item.js";
import { getProductDetailsTool } from "./tools/get_product_details.js";
import { checkMultiItemStockTool } from "./tools/check_multi_item_stock.js";
import { listStoresTool } from "./tools/list_stores.js";
import { checkCartAvailabilityTool } from "./tools/check_cart_availability.js";
import { findBestStoreForCartTool } from "./tools/find_best_store_for_cart.js";
import { findNearbyStoresTool } from "./tools/find_nearby_stores.js";
import { checkDeliveryTool } from "./tools/check_delivery.js";
import { COUNTRY_CODES } from "./data/countries.js";
import { toToolError } from "./utils/errors.js";

// The server reports the version and the home page of the package, read from package.json next to dist/ (or src/ in dev).
const { version, homepage } = createRequire(import.meta.url)("../package.json") as { version: string; homepage: string };

// The tools change only with the version of the server, and are the same for everyone.
const CACHE_HINT = { ttlMs: 60 * 60 * 1000, cacheScope: "public" } as const;

const tools = [listStoresTool, findNearbyStoresTool, getStoreHoursTool, searchProductsTool, checkStoreStockTool, compareStoreStockTool, findBestStoreForItemTool, getProductDetailsTool, checkMultiItemStockTool, checkCartAvailabilityTool, findBestStoreForCartTool, checkDeliveryTool];

// For the model. A client may show it only this at first, and load the tools when it asks for them by name.
const INSTRUCTIONS = `IKEA products and the live stock of IKEA stores, read-only. The stores are in ${COUNTRY_CODES.join(", ")}.

1. search_products gives item numbers. They differ by country, and so do prices: search in the country of the store.
2. find_nearby_stores and list_stores give store IDs.
3. Ask for stock in one call, not store by store or item by item:
- one item at several stores: find_best_store_for_item ranks the stores near a place or in a country, and compare_store_stock also says where in each store the item is.
- several items at one store: check_multi_item_stock.
- a shopping list: find_best_store_for_cart, or check_cart_availability for one store.
4. get_store_hours says when a store is open. Call it before you send someone to a store: the stock tools do not know that it is closed.

Stock is what a customer can take home from the store. It says nothing about delivery: check_delivery does, for a country.`;

// Every tool only reads. All but the two catalog tools call the live IKEA API, so their answers can change between calls.
const CATALOG_ONLY = new Set(["list_stores", "find_nearby_stores"]);

export function listTools() {
  return tools.map(({ name, title, description, inputSchema, outputSchema }) => ({
    name,
    title,
    description,
    inputSchema,
    outputSchema,
    annotations: {
      title, // where clients of 2025-03-26 look for it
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
export async function callTool(name: string, args: unknown, cancelled?: AbortSignal) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${name}`);
  }
  try {
    const answer = await tool.handler(args, cancelled);
    return { content: [{ type: "text" as const, text: JSON.stringify(answer) }], structuredContent: answer };
  } catch (err) {
    return toToolError(name, err);
  }
}

export function createServer(): Server {
  const server = new Server(
    { name: "ikea-mcp", title: "IKEA products and stock", version, websiteUrl: homepage },
    { instructions: INSTRUCTIONS, capabilities: { tools: {} }, cacheHints: { "tools/list": CACHE_HINT, "server/discover": CACHE_HINT } }
  );

  server.setRequestHandler("tools/list", async () => ({ tools: listTools() }));

  server.setRequestHandler("tools/call", async (req, ctx) => {
    const result = await callTool(req.params.name, req.params.arguments, ctx.mcpReq.signal);
    // Before 2026-07-28, structuredContent could only be an object. For those clients this makes a list { result: [...] }.
    return server.projectCallToolResult(result, undefined);
  });

  return server;
}
