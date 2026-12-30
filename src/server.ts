import { createRequire } from "node:module";
import { ProtocolError, ProtocolErrorCode, Server } from "@modelcontextprotocol/server";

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

// The server reports the version and the home page of the package, read from package.json next to dist/ (or src/ in dev).
const { version, homepage } = createRequire(import.meta.url)("../package.json") as { version: string; homepage: string };

// The tools change only with the version of the server, and are the same for everyone.
const CACHE_HINT = { ttlMs: 60 * 60 * 1000, cacheScope: "public" } as const;

const tools = [listStoresTool, findNearbyStoresTool, searchProductsTool, checkStoreStockTool, compareStoreStockTool, findBestStoreForItemTool, getProductDetailsTool, checkMultiItemStockTool, checkCartAvailabilityTool, findBestStoreForCartTool];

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
    { capabilities: { tools: {} }, cacheHints: { "tools/list": CACHE_HINT, "server/discover": CACHE_HINT } }
  );

  server.setRequestHandler("tools/list", async () => ({ tools: listTools() }));

  server.setRequestHandler("tools/call", async (req, ctx) => {
    const result = await callTool(req.params.name, req.params.arguments, ctx.mcpReq.signal);
    // Before 2026-07-28, structuredContent could only be an object. For those clients this makes a list { result: [...] }.
    return server.projectCallToolResult(result, undefined);
  });

  return server;
}
