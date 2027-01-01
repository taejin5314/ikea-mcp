import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { checkStockResponse, projectStock, projectProduct, projectMultiItemStock, type StockResponse } from "../src/services/ikea.js";
import { storeIdsByCountry, STORE_LABELS, STORES, storeLabel, storeLabelFor, storeCountry, allStoreIds } from "../src/data/stores.js";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { COUNTRY_CODES, DEFAULT_LANG_CODE, defaultLangCode, isCountryCode } from "../src/data/countries.js";
import { listStoresTool } from "../src/tools/list_stores.js";
import { checkStoreStockTool } from "../src/tools/check_store_stock.js";
import { compareStoreStockTool } from "../src/tools/compare_store_stock.js";
import { findBestStoreForItemTool } from "../src/tools/find_best_store_for_item.js";
import { findBestStoreForCartTool } from "../src/tools/find_best_store_for_cart.js";
import { searchProductsTool } from "../src/tools/search_products.js";
import { getProductDetailsTool } from "../src/tools/get_product_details.js";
import { checkCartAvailabilityTool } from "../src/tools/check_cart_availability.js";
import { createMcpHandler, type JsonSchemaType } from "@modelcontextprotocol/server";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/server/validators/ajv";
import { callTool as callToolAsServed, createServer, listTools } from "../src/server.js";
import { toToolError, UpstreamShapeError } from "../src/utils/errors.js";
import { CALL_TIMEOUT_MS, fetchJson, REQUEST_TIMEOUT_MS } from "../src/utils/http.js";
import { ZodError } from "zod";
import { distanceKm, nearestStores } from "../src/data/geo.js";
import { catalogRecord, recordLine } from "../scripts/feeds.mjs";
import { STORE_COORDINATES } from "../src/data/store-coordinates.js";
import { findNearbyStoresTool } from "../src/tools/find_nearby_stores.js";
import { resolveTargets } from "../src/tools/targets.js";

// ── Every answer against its output schema ────────────────────────────────────

const outputSchemas = new Map(
  listTools().map(({ name, outputSchema }) => {
    // The schema that the tool lists, with one change: a key that it does not name is an error.
    const closed = JSON.parse(JSON.stringify(outputSchema), (_key, value) =>
      value?.type === "object" && value.additionalProperties === undefined ? { ...value, additionalProperties: false } : value
    );
    return [name, new AjvJsonSchemaValidator().getValidator(closed)];
  })
);

/** callTool, which also holds every answer in this file to the output schema of its tool. */
async function callTool(name: string, args: unknown) {
  const result = await callToolAsServed(name, args);
  if ("structuredContent" in result) {
    const { valid, errorMessage } = outputSchemas.get(name)!(result.structuredContent);
    assert.ok(valid, `${name} does not fit its output schema: ${errorMessage}`);
    assert.equal(result.content[0].text, JSON.stringify(result.structuredContent), `${name} says the same in its text`);
  }
  return result;
}

const answerOf = async (name: string, args: unknown) => JSON.parse((await callTool(name, args)).content[0].text);

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeStockResponse(overrides: Partial<StockResponse> = {}): StockResponse {
  return {
    availabilities: [
      {
        availableForCashCarry: true,
        availableForClickCollect: false,
        buyingOption: {
          cashCarry: {
            availability: {
              quantity: 42,
              updateDateTime: "2026-03-11T00:00:00Z",
              probability: { thisDay: { messageType: "HIGH_IN_STOCK" } },
            },
            eligibleForStockNotification: false,
            unitOfMeasure: "PIECES",
            updateDateTime: "2026-03-11T00:00:00Z",
          },
        },
        classUnitKey: { classUnitCode: "399", classUnitType: "STO" },
        itemKey: { itemNo: "20522046", itemType: "ART" },
      },
    ],
    timestamp: "2026-03-11T00:00:00Z",
    ...overrides,
  };
}

// ── projectStock ──────────────────────────────────────────────────────────────

test("projectStock — stocked item returns correct shape", () => {
  const result = projectStock(makeStockResponse());
  assert.deepEqual(result, {
    availableForCashCarry: true,
    inRange: null,
    quantity: 42,
    messageType: "HIGH_IN_STOCK",
    eligibleForStockNotification: false,
    restocks: [],
    salesLocations: [],
    errors: [],
  });
});

test("projectStock — empty availabilities returns null fields", () => {
  const result = projectStock(makeStockResponse({ availabilities: [] }));
  assert.equal(result.availableForCashCarry, false);
  assert.equal(result.quantity, null);
  assert.equal(result.messageType, null);
  assert.equal(result.eligibleForStockNotification, null);
  assert.deepEqual(result.errors, []);
});

// ── annotateStockErrors (via projectStock.errors) ────────────────────────────

test("projectStock — 404 error annotated as 'item not stocked at this store'", () => {
  const result = projectStock(
    makeStockResponse({
      availabilities: [],
      errors: [{ code: 404, message: "Not found" }],
    })
  );
  assert.ok(Array.isArray(result.errors));
  assert.equal(result.errors![0].code, 404);
  assert.equal(result.errors![0].meaning, "item not stocked at this store");
});

test("projectStock — unknown error code annotated as 'unknown'", () => {
  const result = projectStock(
    makeStockResponse({
      availabilities: [],
      errors: [{ code: 500, message: "Internal Server Error" }],
    })
  );
  assert.equal(result.errors![0].meaning, "unknown");
});

// ── projectProduct ────────────────────────────────────────────────────────────

test("projectProduct — projects expected fields and excludes raw fields", () => {
  const raw = {
    id: "abc",
    itemNo: "20522046",
    itemNoGlobal: "20522046",
    name: "BILLY",
    typeName: "Bookcase",
    itemMeasureReferenceText: '31 1/2x11x79 1/2"',
    mainImageUrl: "https://example.com/img.jpg",
    pipUrl: "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
    onlineSellable: true,
    lastChance: false,
    ratingValue: 4.6,
    ratingCount: 2620,
    salesPrice: { currencyCode: "USD", numeral: 79 },
    validDesignText: "white",
  } as Parameters<typeof projectProduct>[0];

  const out = projectProduct(raw);

  assert.deepEqual(out, {
    itemNo: "20522046",
    name: "BILLY",
    typeName: "Bookcase",
    salesPrice: { amount: 79, currencyCode: "USD" },
    pipUrl: "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
    designText: "white",
    measureText: '31 1/2x11x79 1/2"',
    variants: [],
    numberOfVariants: null,
    ratingValue: 4.6,
    ratingCount: 2620,
    imageUrl: "https://example.com/img.jpg",
  });
});

// ── projectMultiItemStock ─────────────────────────────────────────────────────

function makeAvailability(itemNo: string, quantity: number) {
  return {
    availableForCashCarry: true,
    availableForClickCollect: false,
    buyingOption: {
      cashCarry: {
        availability: {
          quantity,
          updateDateTime: "2026-03-12T00:00:00Z",
          probability: { thisDay: { messageType: "HIGH_IN_STOCK" } },
        },
        eligibleForStockNotification: false,
        unitOfMeasure: "PIECES",
        updateDateTime: "2026-03-12T00:00:00Z",
      },
    },
    classUnitKey: { classUnitCode: "399", classUnitType: "STO" },
    itemKey: { itemNo, itemType: "ART" },
  };
}

test("projectMultiItemStock — preserves input order", () => {
  const result = projectMultiItemStock(
    { availabilities: [makeAvailability("40477340", 5), makeAvailability("20522046", 10)], timestamp: "t" },
    ["20522046", "40477340"]
  );
  assert.deepEqual(result.map((r) => [r.itemNo, r.quantity]), [["20522046", 10], ["40477340", 5]]);
});

test("projectMultiItemStock — one stocked one not stocked", () => {
  const result = projectMultiItemStock(
    {
      availabilities: [makeAvailability("20522046", 10)],
      errors: [{ code: 404, message: "Not found", details: { itemNo: "99999999" } }],
      timestamp: "t",
    },
    ["20522046", "99999999"]
  );
  assert.equal(result[0].availableForCashCarry, true);
  assert.deepEqual(result[0].errors, []);
  assert.equal(result[1].availableForCashCarry, false);
  assert.equal(result[1].quantity, null);
  assert.equal(result[1].errors.length, 1);
  assert.equal(result[1].errors[0].code, 404);
});

test("projectMultiItemStock — invalid store (405) all items get store error", () => {
  const result = projectMultiItemStock(
    {
      availabilities: null,
      errors: [{ code: 405, message: "Store not found" }],
      timestamp: "t",
    },
    ["20522046", "40477340"]
  );
  assert.equal(result.length, 2);
  result.forEach((r) => {
    assert.equal(r.availableForCashCarry, false);
    assert.equal(r.errors[0].code, 405);
    assert.equal(r.errors[0].meaning, "store ID does not exist");
  });
});

// ── Where in the store, and when more arrives ─────────────────────────────────
// Trimmed from live responses of 2026-12-03: store 256 (aisle and bin) and store 659 (department).

const AISLE_AND_BIN_LOCATION = {
  aisleAndBin: { aisle: "38", bin: "00" },
  division: "SELF_SERVE",
  divisionNames: [
    { countryCode: "CA", languageCode: "en", name: "Self serve furniture area" },
    { countryCode: "CA", languageCode: "fr", name: "Dépôt libre-service" },
  ],
  id: "380000",
  recommendationRank: 1,
  type: "AISLE_AND_BIN",
};

const DEPARTMENT_LOCATION = {
  department: {
    id: "SPS122",
    names: [
      { countryCode: "CA", languageCode: "en", name: "Living room storage" },
      { countryCode: "CA", languageCode: "fr", name: "Rangement pour le salon" },
    ],
  },
  division: "SHOWROOM",
  divisionNames: [
    { countryCode: "CA", languageCode: "en", name: "Showroom" },
    { countryCode: "CA", languageCode: "fr", name: "Salle d’exposition" },
  ],
  id: "F02H02",
  recommendationRank: 1,
  type: "DEPARTMENT",
};

const RESTOCK_TOMORROW = {
  earliestDate: "2026-12-03",
  latestDate: "2026-12-03",
  quantity: 10,
  reliability: "HIGH",
  type: "INTERNAL",
  updateDateTime: "2026-12-01T20:08:13.000Z",
};

const RESTOCK_PAST_EMPTY = { ...RESTOCK_TOMORROW, earliestDate: "2026-12-02", latestDate: "2026-12-02", quantity: 0 };

function salesLocationsOf(itemNo: string, locations?: object[]) {
  return {
    classUnitKey: { classUnitCode: "256", classUnitType: "STO" },
    itemKey: { itemNo, itemType: "ART" },
    ...(locations ? { salesLocations: locations } : {}),
  };
}

function withRestocks(itemNo: string, quantity: number, restocks: object[]) {
  const a = makeAvailability(itemNo, quantity);
  return {
    ...a,
    buyingOption: {
      cashCarry: { ...a.buyingOption.cashCarry, availability: { ...a.buyingOption.cashCarry.availability, restocks } },
    },
  };
}

/**
 * `body` is IKEA's answer, or a function from the store id in the request URL to that store's answer. `countryBody` is its
 * answer for all the stores of a country; without one IKEA refuses that request, and the tools ask store by store.
 */
async function callStockTool(name: string, args: object, body: unknown, countryBody: unknown = new Response("no", { status: 403 })) {
  const answer = (url: unknown) => {
    if (String(url).includes("/ru/")) return countryBody;
    return typeof body === "function" ? body(String(url).match(/\/sto\/(\d+)/)?.[1]) : body;
  };
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => {
    const answered = await answer(url);
    return answered instanceof Response ? answered : new Response(JSON.stringify(answered));
  });
  try {
    const result = (await callTool(name, args)) as { isError?: boolean; content: { text: string }[] };
    assert.notEqual(result.isError, true, result.content[0].text);
    return JSON.parse(result.content[0].text);
  } finally {
    fetchMock.mock.restore();
  }
}

test("check_store_stock says the aisle and bin to pick the item up from", async () => {
  const body = { ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])] };
  const out = await callStockTool("check_store_stock", { itemNo: "20522046", storeId: "256" }, body);
  assert.deepEqual(out.salesLocations, [
    { type: "AISLE_AND_BIN", division: "SELF_SERVE", area: "Self serve furniture area", aisle: "38", bin: "00" },
  ]);
  assert.deepEqual(out.restocks, []);
  assert.equal(out.quantity, 42);
});

test("a department location names the department and has no aisle or bin", () => {
  const body = { ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046", [DEPARTMENT_LOCATION])] };
  assert.deepEqual(projectStock(checkStockResponse(body)).salesLocations, [
    { type: "DEPARTMENT", division: "SHOWROOM", area: "Living room storage", aisle: null, bin: null },
  ]);
});

test("sales locations keep IKEA's order; area is the division name without a department, null without either", () => {
  const bare = { division: "WAREHOUSE", id: "W1", recommendationRank: 3, type: "OTHER" };
  const body = {
    ...makeStockResponse(),
    salesLocations: [salesLocationsOf("20522046", [DEPARTMENT_LOCATION, AISLE_AND_BIN_LOCATION, bare])],
  };
  assert.deepEqual(
    projectStock(checkStockResponse(body)).salesLocations.map((l) => [l.type, l.area]),
    [["DEPARTMENT", "Living room storage"], ["AISLE_AND_BIN", "Self serve furniture area"], ["OTHER", null]]
  );
});

// Trimmed from the live answer of 2027-01-01 for 09574367 (MALM bed frame with slats) at store 399.
const SET_OF_TWO = {
  childItems: [
    { itemKey: { itemNo: "00599452", itemType: "ART" }, salesLocations: [{ ...AISLE_AND_BIN_LOCATION, aisleAndBin: { aisle: "38", bin: "32" } }] },
    { itemKey: { itemNo: "90124534", itemType: "ART" }, salesLocations: [{ ...AISLE_AND_BIN_LOCATION, aisleAndBin: { aisle: "42", bin: "13" } }, DEPARTMENT_LOCATION] },
  ],
  classUnitKey: { classUnitCode: "399", classUnitType: "STO" },
  itemKey: { itemNo: "09574367", itemType: "SPR" },
};

test("a set answers the place of each of its parts, and an item that is no set has no parts", async () => {
  const body = {
    availabilities: [makeAvailability("09574367", 3), makeAvailability("20522046", 42)],
    salesLocations: [SET_OF_TWO, salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])],
    timestamp: "t",
  };
  const [set, item] = await callStockTool("check_multi_item_stock", { storeId: "399", itemNos: ["09574367", "20522046"] }, body);
  assert.deepEqual(set.salesLocations, []);
  assert.deepEqual(
    set.parts.map((p: { itemNo: string; salesLocations: { area: string; aisle: string | null; bin: string | null }[] }) => [p.itemNo, p.salesLocations.map((l) => [l.area, l.aisle, l.bin])]),
    [["00599452", [["Self serve furniture area", "38", "32"]]], ["90124534", [["Self serve furniture area", "42", "13"], ["Living room storage", null, null]]]]
  );
  assert.ok(!("parts" in item));
  const one = { ...body, availabilities: [body.availabilities[0]] };
  assert.deepEqual((await callStockTool("check_store_stock", { itemNo: "09574367", storeId: "399" }, one)).parts, set.parts);
  assert.deepEqual((await callStockTool("compare_store_stock", { itemNo: "09574367", storeIds: ["399", "256"] }, one))[1].parts, set.parts);
});

test("a part that IKEA gives no place for is listed with none", () => {
  const body = { availabilities: [makeAvailability("09574367", 3)], salesLocations: [{ ...SET_OF_TWO, childItems: [{ itemKey: { itemNo: "00599452" } }] }], timestamp: "t" };
  assert.deepEqual(projectStock(checkStockResponse(body)).parts, [{ itemNo: "00599452", salesLocations: [] }]);
});

test("check_store_stock passes IKEA's restocks through, a past date and a zero quantity included", async () => {
  const body = { availabilities: [withRestocks("40595942", 1, [RESTOCK_TOMORROW, RESTOCK_PAST_EMPTY])], timestamp: "t" };
  const out = await callStockTool("check_store_stock", { itemNo: "40595942", storeId: "256" }, body);
  assert.deepEqual(out.restocks, [
    { earliestDate: "2026-12-03", latestDate: "2026-12-03", quantity: 10, reliability: "HIGH" },
    { earliestDate: "2026-12-02", latestDate: "2026-12-02", quantity: 0, reliability: "HIGH" },
  ]);
  assert.deepEqual(out.salesLocations, []);
});

test("restocks and salesLocations are [] when IKEA sends none, on error rows and on rows not in range", () => {
  const noInnerList = { ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046")] };
  const cases: unknown[] = [
    makeStockResponse(),
    noInnerList,
    withRange(false),
    { availabilities: null, errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }], timestamp: "t" },
    { availabilities: [], errors: [{ code: 404, message: "Not found" }], timestamp: "t" },
  ];
  for (const body of cases) {
    const row = projectStock(checkStockResponse(body));
    assert.deepEqual([row.restocks, row.salesLocations], [[], []]);
  }
});

test("check_multi_item_stock matches each sales location and restock to its own item", async () => {
  const notInRange = withRange(false).availabilities![0];
  const body = {
    availabilities: [notInRange, withRestocks("90522043", 1, [RESTOCK_TOMORROW])],
    errors: [{ code: 404, message: "Not found", details: { itemNo: "99999999" } }],
    salesLocations: [salesLocationsOf("90522043", [DEPARTMENT_LOCATION]), salesLocationsOf("20522046")],
    timestamp: "t",
  };
  const rows = await callStockTool("check_multi_item_stock", { storeId: "659", itemNos: ["20522046", "90522043", "99999999"] }, body);
  assert.deepEqual(
    rows.map((r: { itemNo: string; restocks: unknown[]; salesLocations: unknown[] }) => [r.itemNo, r.restocks, r.salesLocations]),
    [
      ["20522046", [], []],
      [
        "90522043",
        [{ earliestDate: "2026-12-03", latestDate: "2026-12-03", quantity: 10, reliability: "HIGH" }],
        [{ type: "DEPARTMENT", division: "SHOWROOM", area: "Living room storage", aisle: null, bin: null }],
      ],
      ["99999999", [], []],
    ]
  );
});

test("projectMultiItemStock gives [] for both keys on every row of an unknown store", () => {
  const rows = projectMultiItemStock(
    { availabilities: null, errors: [{ code: 405, message: "Store not found" }], timestamp: "t" },
    ["20522046", "40477340"]
  );
  for (const r of rows) assert.deepEqual([r.restocks, r.salesLocations], [[], []]);
});

test("compare_store_stock rows carry restocks and salesLocations", async () => {
  const body = {
    availabilities: [withRestocks("20522046", 1, [RESTOCK_TOMORROW])],
    salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])],
    timestamp: "t",
  };
  const rows = await callStockTool("compare_store_stock", { itemNo: "20522046", storeIds: ["256", "659"] }, body);
  for (const r of rows) {
    assert.equal(r.restocks.length, 1);
    assert.equal(r.salesLocations[0].aisle, "38");
  }
});

test("the ranking tools and check_cart_availability keep their row keys when IKEA sends locations and restocks", async () => {
  const body = {
    availabilities: [withRestocks("20522046", 5, [RESTOCK_TOMORROW])],
    salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])],
    timestamp: "t",
  };
  const items = [{ itemNo: "20522046", quantity: 1 }];
  const best = await callStockTool("find_best_store_for_item", { itemNo: "20522046", storeIds: ["256"] }, body);
  assert.deepEqual(Object.keys(best.stores[0]), ["storeId", "storeLabel", "availableForCashCarry", "quantity", "messageType"]);
  const cart = await callStockTool("find_best_store_for_cart", { items, storeIds: ["256"] }, body);
  assert.deepEqual(Object.keys(cart.stores[0].items[0]), ["itemNo", "quantity", "inStock", "sufficient"]);
  const check = await callStockTool("check_cart_availability", { storeId: "256", items }, body);
  assert.ok(!JSON.stringify(check).includes("salesLocations") && !JSON.stringify(check).includes("restocks"));
});

test("checkStockResponse names restocks when it is not a list and keeps the value out of the message", () => {
  const body: unknown = { availabilities: [withRestocks("20522046", 1, "soon" as unknown as object[])], timestamp: "t" };
  assert.throws(
    () => checkStockResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      /^IKEA stock response changed: availabilities\.0\.buyingOption\.cashCarry\.availability\.restocks: /.test(err.message) &&
      !err.message.includes("soon")
  );
});

test("checkStockResponse names a missing restock date and a wrong-typed aisle", () => {
  const { earliestDate: _dropped, ...noDate } = RESTOCK_TOMORROW;
  assert.throws(
    () => checkStockResponse({ availabilities: [withRestocks("20522046", 1, [noDate])], timestamp: "t" }),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message === "IKEA stock response changed: availabilities.0.buyingOption.cashCarry.availability.restocks.0.earliestDate is missing"
  );
  const numericAisle = { ...AISLE_AND_BIN_LOCATION, aisleAndBin: { aisle: 38, bin: "00" } };
  assert.throws(
    () => checkStockResponse({ ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046", [numericAisle])] }),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      /^IKEA stock response changed: salesLocations\.0\.salesLocations\.0\.aisleAndBin\.aisle: /.test(err.message)
  );
});

// ── compareStoreStock input resolution ───────────────────────────────────────

import { CheckStoreStockInput, CompareStoreStockInput, CheckCartAvailabilityInput, FindBestStoreForCartInput, FindNearbyStoresInput, ListStoresInput, CheckMultiItemStockInput, FindBestStoreInput, SearchProductsInput, GetProductDetailsInput } from "../src/schemas/index.js";

test("compareStoreStock — storeIds provided, no countryCode: uses storeIds", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "20522046", storeIds: ["399", "026"] });
  assert.deepEqual(input.storeIds, ["399", "026"]);
  assert.equal(input.countryCode, undefined);
});

test("compareStoreStock — neither storeIds nor countryCode: throws", () => {
  assert.throws(
    () => CompareStoreStockInput.parse({ itemNo: "20522046" }),
    /provide storeIds or countryCode/
  );
});

test("compareStoreStock — storeIds takes precedence over countryCode", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "20522046", storeIds: ["399", "026"], countryCode: "CA" });
  assert.deepEqual(input.storeIds, ["399", "026"]);
  assert.equal(input.countryCode, "CA");
  // handler uses storeIds when present; CA countryCode is still captured for API locale
});

// ── storeIdsByCountry ─────────────────────────────────────────────────────────

test("storeIdsByCountry — GB, IE and AU return their stores in store-ID order", () => {
  assert.deepEqual(storeIdsByCountry("GB"), [
    "113", "125", "140", "141", "142", "143", "144", "185", "186", "261", "262", "263", "264",
    "265", "266", "267", "461", "519", "548", "567", "642", "702", "1010", "1201", "1202", "1203",
  ]);
  assert.deepEqual(storeIdsByCountry("IE"), ["038", "1168"]);
  assert.deepEqual(storeIdsByCountry("AU"), ["006", "377", "384", "385", "446", "451", "460", "556", "557", "919"]);
});

test("storeIdsByCountry — the ten countries added from IKEA's lists on 2026-12-03 have their stores and labels", () => {
  const added = { DE: 55, FR: 38, IT: 25, SE: 22, ES: 23, NL: 13, PL: 13, DK: 6, FI: 6, JP: 12 } as const;
  for (const [cc, count] of Object.entries(added)) {
    const ids = storeIdsByCountry(cc as keyof typeof added);
    assert.equal(ids.length, count, cc);
    assert.deepEqual(ids, [...ids].sort((a, b) => Number(a) - Number(b)), `${cc} in store-ID order`);
  }
  assert.equal(storeLabel("129"), "129 (Waltersdorf, Berlin, DE)");
  assert.equal(storeLabel("285"), "285 (Velizy, FR)");
  assert.equal(storeLabel("234"), "234 (Anagnina, Rome, IT)");
  assert.equal(storeLabel("012"), "012 (Kungens Kurva, Stockholm, SE)");
  assert.equal(storeLabel("282"), "282 (San Sebastián de los Reyes, Madrid, ES)");
  assert.equal(storeLabel("088"), "088 (Amsterdam, NL)");
  assert.equal(storeLabel("307"), "307 (Targówek, Warszawa, PL)");
  assert.equal(storeLabel("094"), "094 (Tåstrup, Copenhagen, DK)");
  assert.equal(storeLabel("202"), "202 (Espoo, FI)");
  assert.equal(storeLabel("447"), "447 (Bay, Tokyo, JP)");
});

test("storeIdsByCountry — CZ returns the four Czech stores in store-ID order, with their labels", () => {
  assert.deepEqual(storeIdsByCountry("CZ"), ["178", "278", "309", "408"]);
  assert.equal(storeLabel("178"), "178 (Zlicin, Praha, CZ)");
  assert.equal(storeLabel("278"), "278 (Brno, CZ)");
});

test("storeIdsByCountry — the countries partition all stores exactly", () => {
  const byCountry = COUNTRY_CODES.map((cc) => storeIdsByCountry(cc));
  const all = allStoreIds();
  assert.ok(byCountry.every((ids) => ids.length > 0), "every country has stores");
  assert.equal(byCountry.flat().length, all.length);
  assert.equal(new Set(byCountry.flat()).size, all.length);
  assert.equal(Object.keys(STORE_LABELS).length, all.length);
});

// ── CheckCartAvailabilityInput schema ────────────────────────────────────────

test("checkCartAvailability schema — valid input parses and normalizes itemNo", () => {
  const input = CheckCartAvailabilityInput.parse({
    storeId: "399",
    items: [{ itemNo: "005.221.32", quantity: 2 }],
  });
  assert.equal(input.storeId, "399");
  assert.equal(input.items[0].itemNo, "00522132");
  assert.equal(input.items[0].quantity, 2);
});

test("checkCartAvailability schema — quantity defaults to 1", () => {
  const input = CheckCartAvailabilityInput.parse({
    storeId: "399",
    items: [{ itemNo: "20522046" }],
  });
  assert.equal(input.items[0].quantity, 1);
});

test("checkCartAvailability schema — rejects empty items array", () => {
  assert.throws(() => CheckCartAvailabilityInput.parse({ storeId: "399", items: [] }));
});

// ── Shopping lists ────────────────────────────────────────────────────────────

/** One store's answer: its quantity of each item, and IKEA's 404 for each item it does not stock. */
function storeStock(quantities: Record<string, number>, notStocked: string[] = []) {
  return {
    availabilities: Object.entries(quantities).map(([itemNo, quantity]) => makeAvailability(itemNo, quantity)),
    errors: notStocked.map((itemNo) => ({ code: 404, message: "Not found", details: { itemNo } })),
    timestamp: "t",
  };
}

const UNKNOWN_STORE = { errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }], timestamp: "t" };

type CartRow = { itemNo: string; quantity: number; inStock: number | null; sufficient: boolean; errors: { meaning: string }[] };

test("check_cart_availability needs the wanted quantity of every item for allSufficient", async () => {
  const stock = storeStock({ "20522046": 10, "40477340": 5 });
  const check = async (billy: number, oak: number) => {
    const items = [{ itemNo: "40477340", quantity: oak }, { itemNo: "20522046", quantity: billy }];
    const out = await callStockTool("check_cart_availability", { storeId: "399", items }, stock);
    return [out.allSufficient, out.items.map((i: CartRow) => [i.itemNo, i.quantity, i.inStock, i.sufficient])];
  };
  assert.deepEqual(await check(3, 5), [true, [["40477340", 5, 5, true], ["20522046", 3, 10, true]]]);
  assert.deepEqual(await check(3, 6), [false, [["40477340", 6, 5, false], ["20522046", 3, 10, true]]]);
});

test("check_cart_availability says which item the store does not stock", async () => {
  const items = [{ itemNo: "20522046" }, { itemNo: "40477340" }, { itemNo: "00263850" }];
  // IKEA names 40477340 in its errors and leaves 00263850 out of the answer.
  const out = await callStockTool("check_cart_availability", { storeId: "399", items }, storeStock({ "20522046": 10 }, ["40477340"]));
  assert.equal(out.allSufficient, false);
  assert.deepEqual(
    out.items.map((i: CartRow) => [i.itemNo, i.inStock, i.sufficient, i.errors.map((e) => e.meaning)]),
    [
      ["20522046", 10, true, []],
      ["40477340", null, false, ["item not stocked at this store"]],
      ["00263850", null, false, ["item not stocked at this store"]],
    ]
  );
});

test("check_cart_availability gives IKEA's error for the store on every item, not a claim that the item is not stocked", async () => {
  const body = { errors: [{ code: 500, message: "Internal error" }], timestamp: "t" };
  const out = await callStockTool("check_cart_availability", { storeId: "399", items: [{ itemNo: "20522046" }, { itemNo: "40477340" }] }, body);
  for (const item of out.items) assert.deepEqual(item.errors, [{ code: 500, message: "Internal error", meaning: "unknown" }]);
});

test("check_cart_availability says on every item that the store does not exist", async () => {
  const out = await callStockTool("check_cart_availability", { storeId: "999", items: [{ itemNo: "20522046" }, { itemNo: "40477340" }] }, UNKNOWN_STORE);
  assert.equal(out.allSufficient, false);
  assert.deepEqual(
    out.items.map((i: CartRow) => [i.inStock, i.sufficient, i.errors.map((e) => e.meaning)]),
    [[null, false, ["store ID does not exist"]], [null, false, ["store ID does not exist"]]]
  );
});

test("find_best_store_for_cart ranks by the items a store can fill, then by its total stock, then by store id", async () => {
  const stock: Record<string, unknown> = {
    "399": storeStock({ "20522046": 50 }, ["40477340"]), // the most stock, but only one of the two items
    "256": storeStock({ "20522046": 2, "40477340": 1 }),
    "149": storeStock({ "20522046": 10, "40477340": 5 }),
    "026": storeStock({ "20522046": 10, "40477340": 5 }),
  };
  const rank = (maxResults: number) =>
    callStockTool(
      "find_best_store_for_cart",
      { items: [{ itemNo: "20522046", quantity: 2 }, { itemNo: "40477340" }], storeIds: ["399", "256", "149", "026"], maxResults },
      (id: string) => stock[id]
    );
  const all = await rank(4);
  assert.deepEqual(
    all.stores.map((s: { storeId: string; fulfilledCount: number; totalCount: number; allSufficient: boolean }) => [s.storeId, s.fulfilledCount, s.totalCount, s.allSufficient]),
    [["026", 2, 2, true], ["149", 2, 2, true], ["256", 2, 2, true], ["399", 1, 2, false]]
  );
  assert.deepEqual(all.stores[3].items, [
    { itemNo: "20522046", quantity: 2, inStock: 50, sufficient: true },
    { itemNo: "40477340", quantity: 1, inStock: null, sufficient: false },
  ]);
  const two = await rank(2);
  assert.deepEqual([two.stores.map((s: { storeId: string }) => s.storeId), two.searched], [["026", "149"], 4]);
});

// ── FindBestStoreForCartInput schema ──────────────────────────────────────────

test("findBestStoreForCart schema — valid input parses and normalizes itemNo", () => {
  const input = FindBestStoreForCartInput.parse({
    items: [{ itemNo: "005.221.32", quantity: 2 }],
    countryCode: "ca",
  });
  assert.equal(input.items[0].itemNo, "00522132");
  assert.equal(input.items[0].quantity, 2);
  assert.equal(input.countryCode, "CA");
  assert.equal(input.maxResults, 3);
});

test("findBestStoreForCart schema — quantity defaults to 1", () => {
  const input = FindBestStoreForCartInput.parse({ items: [{ itemNo: "20522046" }], countryCode: "CA" });
  assert.equal(input.items[0].quantity, 1);
});

test("findBestStoreForCart schema — rejects empty items array", () => {
  assert.throws(() => FindBestStoreForCartInput.parse({ items: [], countryCode: "CA" }));
});

// ── CheckMultiItemStockInput schema ──────────────────────────────────────────

test("checkMultiItemStock schema — normalizes itemNos", () => {
  const input = CheckMultiItemStockInput.parse({ storeId: "399", itemNos: ["005.221.32", "20522046"] });
  assert.equal(input.itemNos[0], "00522132");
  assert.equal(input.itemNos[1], "20522046");
});

test("checkMultiItemStock schema — rejects empty itemNos array", () => {
  assert.throws(() => CheckMultiItemStockInput.parse({ storeId: "399", itemNos: [] }));
});

// ── FindBestStoreInput schema ────────────────────────────────────────────────

test("findBestStore schema — defaults maxResults to 3", () => {
  const input = FindBestStoreInput.parse({ itemNo: "20522046", countryCode: "CA" });
  assert.equal(input.maxResults, 3);
});

test("findBestStore schema — normalizes itemNo", () => {
  const input = FindBestStoreInput.parse({ itemNo: "005.221.32", countryCode: "CA" });
  assert.equal(input.itemNo, "00522132");
});

// ── Canary — upstream IKEA stock API shape ────────────────────────────────────
// Gate with CANARY=1 to avoid hitting the live API in normal test runs.

if (process.env.CANARY) {
  test("canary — upstream stock API shape is stable", async () => {
    const res = await fetch(
      "https://api.ingka.ikea.com/cia/availabilities/sto/399?itemNos=20522046&expand=StoresList,Restocks",
      { headers: { "X-Client-Id": "b6c117e5-ae61-4ef5-b4cc-e0b1e37f0631", Accept: "application/json" } }
    );
    assert.ok(res.ok, `unexpected HTTP status: ${res.status}`);
    const data = await res.json() as Record<string, unknown>;
    assert.ok("timestamp" in data, "timestamp field missing");
    assert.ok("availabilities" in data, "availabilities field missing");
    if (Array.isArray(data.availabilities) && data.availabilities.length > 0) {
      const a = data.availabilities[0] as Record<string, unknown>;
      assert.ok("itemKey" in a, "itemKey missing");
      assert.ok("availableForCashCarry" in a, "availableForCashCarry missing");
      const cc = a.buyingOption as Record<string, unknown>;
      const avail = (cc?.cashCarry as Record<string, unknown>)?.availability as Record<string, unknown>;
      assert.equal(typeof avail?.quantity, "number", "quantity is not a number");
    }
  });
}

// ── countries ─────────────────────────────────────────────────────────────────

test("countries — COUNTRY_CODES starts with US, CA, NO and KR in that order, without repeats", () => {
  assert.deepEqual(COUNTRY_CODES.slice(0, 4), ["US", "CA", "NO", "KR"]);
  assert.equal(new Set(COUNTRY_CODES).size, COUNTRY_CODES.length);
});

test("countries — every country has a default language", () => {
  for (const cc of COUNTRY_CODES) {
    assert.equal(typeof DEFAULT_LANG_CODE[cc], "string");
  }
  assert.deepEqual(DEFAULT_LANG_CODE, { US: "en", CA: "en", NO: "no", KR: "ko", GB: "en", IE: "en", AU: "en",
    DE: "de", FR: "fr", IT: "it", SE: "sv", ES: "es", NL: "nl", PL: "pl", DK: "da", FI: "fi", JP: "ja",
    CZ: "cs",
    AT: "de", BE: "nl", CH: "de", PT: "pt", HU: "hu", SK: "sk", SI: "sl", HR: "hr", RS: "sr", RO: "ro",
    EE: "et", LV: "lv", LT: "lt", IN: "en", CN: "zh", SG: "en", MY: "en", TH: "th", PH: "en", NZ: "en",
    MX: "es", CL: "es", CO: "es", AE: "en", SA: "en", KW: "en", QA: "en", BH: "en", OM: "en", JO: "en",
    EG: "en", MA: "fr", IL: "he",
  });
});

test("countries — defaultLangCode falls back to en for unknown countries", () => {
  assert.equal(defaultLangCode("NO"), "no");
  assert.equal(defaultLangCode("US"), "en");
  assert.equal(defaultLangCode("KR"), "ko");
  assert.equal(defaultLangCode("BR"), "en");
  assert.equal(defaultLangCode(""), "en");
});

test("countries — isCountryCode is a type guard over COUNTRY_CODES", () => {
  assert.equal(isCountryCode("NO"), true);
  assert.equal(isCountryCode("no"), false);
  assert.equal(isCountryCode("BR"), false);
});

// ── store catalog labels ──────────────────────────────────────────────────────

// Stores that left the catalog since v1.6.2, and stores that joined it. Every other US and CA label is frozen.
const REMOVED_SINCE_V162 = ["508"]; // Memphis: inactive in the stock API
const ADDED_SINCE_V162: Record<string, string> = {
  "658": "658 (San Francisco, CA)",
  "1013": "1013 (Rockwall, TX)",
  "1100": "1100 (Pharr, TX)",
  "1130": "1130 (Chantilly, VA)",
  "1132": "1132 (Scottsdale, AZ)",
  "1232": "1232 (Huntsville, AL)",
  "1244": "1244 (Sarasota, FL)",
  "1253": "1253 (Webster, TX)",
  "1284": "1284 (Culver City, CA)",
  "1309": "1309 (Tulsa, OK)",
  "1340": "1340 (London, ON, CA)",
};

test("stores — US and CA labels from the v1.6.2 catalog are byte-identical; changes since are listed", () => {
  const expected = JSON.parse(
    readFileSync(new URL("./fixtures/store-labels-v1.6.2.json", import.meta.url), "utf8")
  ) as Record<string, string>;
  assert.equal(Object.keys(expected).length, 67);
  for (const id of REMOVED_SINCE_V162) delete expected[id];
  const actual: Record<string, string> = {};
  for (const s of STORES) {
    if (s.countryCode === "US" || s.countryCode === "CA") actual[s.storeId] = storeLabelFor(s);
  }
  assert.deepEqual(actual, { ...expected, ...ADDED_SINCE_V162 });
});

test("stores — every catalog store has a coordinate", () => {
  assert.deepEqual(
    STORES.filter((s) => !STORE_COORDINATES[s.storeId]).map((s) => s.storeId),
    []
  );
});

test("stores — Norwegian labels use name, city and NO", () => {
  assert.equal(storeLabel("095"), "095 (Furuset, Oslo, NO)");
  assert.equal(storeLabel("007"), "007 (Sørlandet, Kristiansand, NO)");
  assert.equal(storeLabel("441"), "441 (Åsane, Bergen, NO)");
  assert.equal(STORE_LABELS["390"], "390 (Ringsaker, Hamar, NO)");
  assert.equal(storeLabel("1352"), "1352 (Østfoldhallene, Østfold, NO)");
});

test("stores — Korean labels follow IKEA's store name: area, city and KR", () => {
  assert.equal(storeLabel("522"), "522 (Goyang, Seoul, KR)");
  assert.equal(storeLabel("602"), "602 (Dongbusan, Busan, KR)");
  assert.equal(storeLabel("1358"), "1358 (Hyundai Premium, Daejeon, KR)");
  assert.equal(storeCountry("726"), "KR");
});

test("stores — UK, Irish and Australian labels follow IKEA's store name", () => {
  assert.equal(storeLabel("113"), "113 (Belfast, GB)");
  assert.equal(storeLabel("141"), "141 (Wembley, London, GB)");
  assert.equal(storeLabel("038"), "038 (Ballymun, Dublin, IE)");
  assert.equal(storeLabel("385"), "385 (Rhodes, Sydney, AU)");
  assert.equal(storeLabel("006"), "006 (Springvale, Melbourne, AU)");
});

test("stores — a store that IKEA lists under the name of a company, or in Chinese, has a label of its own", () => {
  assert.equal(storeLabel("802"), "802 (Siyuanqiao, Beijing, CN)");
  assert.equal(storeLabel("045"), "045 (Alexandra, Singapore, SG)");
  assert.equal(storeLabel("218"), "218 (Festival City, Dubai, AE)");
  assert.equal(storeLabel("612"), "612 (Oceania, Mexico City, MX)");
  assert.equal(storeLabel("206"), "206 (Netanya, IL)");
  assert.equal(storeLabel("423"), "423 (Mons, BE)");
});

test("catalogRecord — outside US and CA, IKEA's store name gives the city and the name", () => {
  const korea = [
    { id: 522, name: "IKEA Seoul - Goyang", address: { city: "고양시" } },
    { id: 373, name: "IKEA Seoul - Gwangmyeong", address: { city: "광명시" } },
    { id: 582, name: "IKEA Seoul - Giheung", address: { city: "용인시" } },
    { id: 602, name: "IKEA Busan - Dongbusan", address: { city: "부산광역시 기장군" } },
    { id: 726, name: "IKEA Seoul - Gangdong", address: { city: "서울특별시" } },
    { id: 1358, name: "IKEA Daejeon - Hyundai Premium", address: { city: "대전" } },
  ];
  for (const store of korea) {
    const record = catalogRecord("KR", store);
    assert.equal(storeLabelFor(record), storeLabel(String(store.id)), `${store.name} matches the catalog`);
  }
  assert.deepEqual(catalogRecord("KR", korea[5]), { storeId: "1358", name: "Hyundai Premium", city: "Daejeon", countryCode: "KR" });
  assert.equal(recordLine(catalogRecord("KR", korea[0])), '{ storeId: "522", name: "Goyang", city: "Seoul", countryCode: "KR" },');
  assert.deepEqual(catalogRecord("KR", { id: 9, name: "IKEA Ulsan" }), { storeId: "9", city: "Ulsan", countryCode: "KR" });
  assert.deepEqual(catalogRecord("AU", { id: 460, name: "IKEA Brisbane, North Lakes" }), { storeId: "460", name: "North Lakes", city: "Brisbane", countryCode: "AU" });
  assert.equal(storeLabel("460"), "460 (North Lakes, Brisbane, AU)");
  assert.deepEqual(catalogRecord("FR", { id: 285, name: "Ikea Velizy" }), { storeId: "285", city: "Velizy", countryCode: "FR" });
  assert.equal(storeLabelFor(catalogRecord("IE", { id: 1168, name: "IKEA Dublin - The Park, Carrickmines" })), storeLabel("1168"));
});

test("a city IKEA writes with spaced hyphens keeps its whole name in the catalog", () => {
  assert.equal(storeLabel("345"), "345 (Clermont-Ferrand, FR)");
  assert.equal(storeLabel("1173"), "1173 (Vitoria-Gasteiz, ES)");
  assert.equal(storeLabel("245"), "245 (Altona, Hamburg, DE)");
});

test("catalogRecord — US and CA records keep the address city and the state or province", () => {
  const record = catalogRecord("US", { id: 1244, name: "IKEA Sarasota", address: { city: "Sarasota", stateProvinceCode: "USFL" } });
  assert.deepEqual(record, { storeId: "1244", city: "Sarasota", region: "FL", countryCode: "US" });
  assert.equal(recordLine(record), '{ storeId: "1244", city: "Sarasota", region: "FL", countryCode: "US" },');
  assert.equal(storeLabelFor(catalogRecord("CA", { id: 1340, name: "IKEA London", address: { city: "London", stateProvinceCode: "CAON" } })), storeLabel("1340"));
});

test("stores — storeLabel and storeCountry are undefined for unknown IDs", () => {
  assert.equal(storeLabel("999"), undefined);
  assert.equal(storeCountry("999"), undefined);
  assert.equal(storeCountry("095"), "NO");
  assert.equal(storeCountry("399"), "US");
  assert.equal(storeCountry("149"), "CA");
});

// ── country enum and langCode defaults ────────────────────────────────────────

test("ListStoresInput — accepts lowercase no and normalises to NO", () => {
  assert.equal(ListStoresInput.parse({ countryCode: "no" }).countryCode, "NO");
  assert.equal(ListStoresInput.parse({ countryCode: "CA" }).countryCode, "CA");
  assert.equal(ListStoresInput.parse({ countryCode: "kr" }).countryCode, "KR");
});

test("ListStoresInput — rejects countries outside the catalog", () => {
  assert.throws(() => ListStoresInput.parse({ countryCode: "BR" }));
});

test("CompareStoreStockInput — countryCode NO is accepted", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "00263850", countryCode: "no" });
  assert.equal(input.countryCode, "NO");
  assert.equal(input.storeIds, undefined);
  assert.equal(CompareStoreStockInput.parse({ itemNo: "00522047", countryCode: "kr" }).countryCode, "KR");
});

test("SearchProductsInput — langCode defaults to the country's language", () => {
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "KR" }).langCode, "ko");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "kr" }).langCode, "ko");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "NO" }).langCode, "no");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "no" }).langCode, "no");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "CA" }).langCode, "en");
  assert.equal(SearchProductsInput.parse({ query: "billy" }).langCode, "en");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "BR" }).langCode, "en");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "SE" }).langCode, "sv");
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "JP" }).langCode, "ja");
});

test("SearchProductsInput — explicit langCode wins over the country default", () => {
  const input = SearchProductsInput.parse({ query: "billy", countryCode: "NO", langCode: "en" });
  assert.equal(input.langCode, "en");
  assert.equal(input.countryCode, "NO");
  assert.equal(input.size, 10);
});

test("GetProductDetailsInput — langCode defaults to the country's language", () => {
  assert.equal(GetProductDetailsInput.parse({ itemNo: "00263850", countryCode: "NO" }).langCode, "no");
  assert.equal(GetProductDetailsInput.parse({ itemNo: "00263850" }).langCode, "en");
  assert.equal(GetProductDetailsInput.parse({ itemNo: "00522047", countryCode: "KR" }).langCode, "ko");
  assert.equal(GetProductDetailsInput.parse({ itemNo: "00263850", countryCode: "NO", langCode: "en" }).langCode, "en");
});

// ── inRange ───────────────────────────────────────────────────────────────────

function withRange(inRange: boolean, quantity?: number): StockResponse {
  const base = makeStockResponse();
  const a = base.availabilities![0];
  const cashCarry: typeof a.buyingOption.cashCarry = {
    ...a.buyingOption.cashCarry,
    range: { inRange },
  };
  if (quantity === undefined) {
    // Not in range: the API omits availability entirely.
    delete cashCarry.availability;
  } else {
    cashCarry.availability = { ...a.buyingOption.cashCarry.availability!, quantity };
  }
  return {
    ...base,
    availabilities: [{ ...a, availableForCashCarry: inRange, buyingOption: { ...a.buyingOption, cashCarry } }],
  };
}

test("projectStock — inRange false with no quantity means item not sold here", () => {
  const result = projectStock(withRange(false));
  assert.equal(result.inRange, false);
  assert.equal(result.quantity, null);
  assert.equal(result.availableForCashCarry, false);
  assert.deepEqual(result.errors, []);
});

test("projectMultiItemStock — inRange per row, null on 405 and not-found", () => {
  const stocked = projectMultiItemStock(
    { availabilities: [makeAvailability("20522046", 3)], timestamp: "t" },
    ["20522046", "99999999"]
  );
  assert.equal(stocked[0].inRange, null); // makeAvailability has no range
  assert.equal(stocked[1].inRange, null);
  assert.equal(stocked[1].errors[0].code, 404);

  const storeError = projectMultiItemStock(
    { availabilities: null, errors: [{ code: 405, message: "Store not found" }], timestamp: "t" },
    ["20522046"]
  );
  assert.equal(storeError[0].inRange, null);

  const inRange = projectMultiItemStock(withRange(true, 7), ["20522046"]);
  assert.equal(inRange[0].inRange, true);
  const notInRange = projectMultiItemStock(withRange(false), ["20522046"]);
  assert.equal(notInRange[0].inRange, false);
  assert.equal(notInRange[0].quantity, null);
});

test("check_cart_availability — item outside the store's range is insufficient, not a crash", async () => {
  const body = withRange(false);
  const fetchMock = mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } })
  );
  try {
    const out = (await answerOf("check_cart_availability", { storeId: "095", items: [{ itemNo: "20522046", quantity: 1 }] })) as {
      allSufficient: boolean;
      items: { inStock: number | null; sufficient: boolean; inRange: boolean | null; errors: unknown[] }[];
    };
    assert.equal(out.allSufficient, false);
    assert.equal(out.items[0].inStock, null);
    assert.equal(out.items[0].sufficient, false);
    assert.equal(out.items[0].inRange, false);
    assert.deepEqual(out.items[0].errors, []);
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

// ── Stock response check ──────────────────────────────────────────────────────

test("checkStockResponse names quantity when it is a string and keeps the value out of the message", () => {
  const base = withRange(true, 7);
  const item = base.availabilities![0];
  const cashCarry = item.buyingOption.cashCarry;
  const body: unknown = {
    ...base,
    availabilities: [
      {
        ...item,
        buyingOption: {
          ...item.buyingOption,
          cashCarry: { ...cashCarry, availability: { ...cashCarry.availability!, quantity: "forty-two" } },
        },
      },
    ],
  };
  assert.throws(
    () => checkStockResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      /^IKEA stock response changed: availabilities\.0\.buyingOption\.cashCarry\.availability\.quantity: /.test(err.message) &&
      !err.message.includes("forty-two")
  );
});

test("checkStockResponse accepts the live answer for an unknown store: errors and no availabilities key", () => {
  // Captured from the live API on 14 November 2026 for store 999.
  const body: unknown = {
    errors: [
      { code: 405, details: { classUnitCode: "999", classUnitType: "STO" }, message: "ClassUnitCode doesn't exist" },
    ],
    timestamp: "2026-11-14T20:50:32.813Z",
    traceId: "10028873663796547713",
  };
  assert.equal(checkStockResponse(body), body);
  assert.equal(projectStock(body as StockResponse).errors[0]?.meaning, "store ID does not exist");
});

test("checkStockResponse rejects a response with neither availabilities nor errors", () => {
  assert.throws(
    () => checkStockResponse({ timestamp: "t" }),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message === "IKEA stock response changed: response: neither availabilities nor errors is present"
  );
});

test("checkStockResponse rejects a response that is not an object", () => {
  assert.throws(
    () => checkStockResponse([]),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message.startsWith("IKEA stock response changed: response: ")
  );
});

/** The same answer with a field this server does not know in every object. */
function withUnknownFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withUnknownFields);
  if (value === null || typeof value !== "object") return value;
  return { unknown: 1, ...Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withUnknownFields(v)])) };
}

test("a field that IKEA adds anywhere in its answer does not fail a call", async () => {
  const stock = {
    availabilities: [{ ...withRestocks("20522046", 7, [RESTOCK_TOMORROW]) }, { ...withRange(false).availabilities![0], itemKey: { itemNo: "00263850" } }],
    errors: [{ code: 404, message: "Not found", details: { itemNo: "40477340" } }],
    salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION, DEPARTMENT_LOCATION])],
    timestamp: "t",
  };
  const rows = await callStockTool("check_multi_item_stock", { storeId: "399", itemNos: ["20522046", "00263850", "40477340"] }, withUnknownFields(stock));
  assert.deepEqual(rows.map((r: { quantity: number | null; salesLocations: unknown[] }) => [r.quantity, r.salesLocations.length]), [[7, 2], [null, 0], [null, 0]]);
  const found = await callStockTool("search_products", { query: "billy" }, withUnknownFields(searchBodyWithVariants()));
  assert.equal(found.items[0].variants.length, 2);
});

// ── Search response check ────────────────────────────────────────────────────

// Captured from the live API on 14 November 2026 (US, q=20522046).
function makeSearchProduct(): Record<string, unknown> {
  return {
    id: "20522046",
    itemNo: "20522046",
    itemNoGlobal: "20522046",
    name: "BILLY",
    typeName: "Bookcase",
    itemMeasureReferenceText: '31 1/2x11x79 1/2 "',
    mainImageUrl: "https://www.ikea.com/us/en/images/products/billy-bookcase-white__1590272_pe1038911_s5.jpg",
    pipUrl: "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
    ratingValue: 4.5,
    ratingCount: 2126,
    validDesignText: "white",
    onlineSellable: true,
    salesPrice: { currencyCode: "USD", numeral: 79 },
  };
}

function makeSearchResponse(
  items: unknown[] = [
    { type: "PRODUCT", product: makeSearchProduct() },
    { type: "CONTENT", metadata: {}, content: {}, label: "…", actionTokens: {}, isBreakout: false },
  ],
  max: number = items.length
): Record<string, unknown> {
  return {
    usergroup: "…",
    testActivationTriggers: [],
    searchResultPage: {
      searchPhrase: "20522046",
      products: { main: { items, start: 0, end: items.length, max } },
    },
  };
}

function searchBodyWithProduct(product: Record<string, unknown>): Record<string, unknown> {
  return makeSearchResponse([{ type: "PRODUCT", product }]);
}

// Two of the four other colors IKEA sent with 20522046, in IKEA's order (live, US, 3 December 2026).
function makeSearchVariants(): Record<string, unknown>[] {
  return [
    { itemNo: "40477340", name: "BILLY", validDesignText: "black oak effect", itemMeasureReferenceText: '31 1/2x11x79 1/2 "', salesPrice: { currencyCode: "USD", numeral: 89 } },
    { itemNo: "50508652", name: "BILLY", validDesignText: "brown walnut effect", itemMeasureReferenceText: '31 1/2x11x79 1/2 "', salesPrice: { currencyCode: "USD", numeral: 89 } },
  ];
}

function searchBodyWithVariants(variants: unknown[] = makeSearchVariants(), numberOfVariants = variants.length): Record<string, unknown> {
  return searchBodyWithProduct({ ...makeSearchProduct(), gprDescription: { numberOfVariants, variants } });
}

// A page with one product that has no price, before one that this server can read.
function makePageWithOddProduct(): Record<string, unknown> {
  const { salesPrice, ...noPrice } = makeSearchProduct();
  return makeSearchResponse([
    { type: "PRODUCT", product: { ...noPrice, itemNo: "00639146", itemNoGlobal: "00639146" } },
    { type: "PRODUCT", product: makeSearchProduct() },
  ]);
}

test("a product the server cannot read is left out and counted, and the others are answered", async () => {
  const found = await callStockTool("search_products", { query: "billy" }, makePageWithOddProduct());
  assert.deepEqual([found.items.map((i: { itemNo: string }) => i.itemNo), found.unreadable], [["20522046"], 1]);
  const details = await callStockTool("get_product_details", { itemNo: "20522046" }, makePageWithOddProduct());
  assert.equal(details.itemNo, "20522046");
  const usual = await callStockTool("search_products", { query: "billy" }, makeSearchResponse());
  assert.equal(usual.unreadable, 0);
});

test("get_product_details names the changed field when the server cannot read the product it was asked for", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makePageWithOddProduct())));
  try {
    const result = (await callTool("get_product_details", { itemNo: "00639146" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.equal(
      result.content[0].text,
      "get_product_details failed: IKEA search response changed: searchResultPage.products.main.items.0.product.salesPrice is missing. This server needs an update."
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products names the field IKEA changed, and keeps its value out of the message", async () => {
  const product = makeSearchProduct();
  const { itemNo, ...variant } = makeSearchVariants()[0];
  const at = "searchResultPage.products.main.items";
  const cases: [unknown, string][] = [
    [{ searchResultPage: { products: { main: { start: 0, end: 0, max: 0 } } } }, `${at} is missing`],
    [searchBodyWithProduct({ ...product, salesPrice: { currencyCode: "USD" } }), `${at}.0.product.salesPrice.numeral is missing`],
    [searchBodyWithVariants([variant]), `${at}.0.product.gprDescription.variants.0.itemNo is missing`],
    [searchBodyWithProduct({ ...product, name: 98765 }), `${at}.0.product.name: expected string, received number`],
    [searchBodyWithProduct({ ...product, ratingValue: "4.5" }), `${at}.0.product.ratingValue: expected number, received string`],
    [[], "response: expected object, received array"],
  ];
  for (const [body, reason] of cases) {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
    try {
      const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
      assert.equal(result.isError, true, reason);
      assert.equal(result.content[0].text, `search_products failed: IKEA search response changed: ${reason}. This server needs an update.`);
    } finally {
      fetchMock.mock.restore();
    }
  }
});

function makeChangedSearchResponse(): unknown {
  const { salesPrice, ...product } = makeSearchProduct();
  return makeSearchResponse([{ type: "PRODUCT", product: { ...product, price: salesPrice } }]);
}

test("callTool reports a changed search response as a tool error instead of undefined prices", async () => {
  const body = makeChangedSearchResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.equal(
      result.content[0].text,
      "search_products failed: IKEA search response changed: searchResultPage.products.main.items.0.product.salesPrice is missing. This server needs an update."
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("callTool reports a changed search response from get_product_details as a tool error", async () => {
  const body = makeChangedSearchResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("get_product_details", { itemNo: "20522046" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^get_product_details failed: IKEA search response changed: /);
  } finally {
    fetchMock.mock.restore();
  }
});

test("a changed search response is not retried and leaks neither the request URL nor the query", async () => {
  const body = makeChangedSearchResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.ok(!result.content[0].text.includes("sik.search.blue.cdtapps.com"));
    assert.ok(!result.content[0].text.includes("billy"));
    assert.ok(!result.content[0].text.includes("Invalid input"));
  } finally {
    fetchMock.mock.restore();
  }
});

for (const [name, args] of [
  ["search_products", { query: "billy", countryCode: "UK" }],
  ["get_product_details", { itemNo: "20522046", countryCode: "UK" }],
] as const) {
  test(`${name} says IKEA has no site for a countryCode and langCode the search answers 404 for`, async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response("Not Found", { status: 404 }));
    try {
      const result = (await callTool(name, args)) as ToolCallResult;
      assert.equal(result.isError, true);
      assert.equal(
        result.content[0].text,
        `${name} failed: IKEA has no site for countryCode "UK" and langCode "en". ` +
          `Use the code of an IKEA market and a language of that site (the United Kingdom is "GB").`
      );
    } finally {
      fetchMock.mock.restore();
    }
  });
}

test("the missing-site message names GB only when the caller passed UK", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("Not Found", { status: 404 }));
  try {
    const result = (await callTool("search_products", { query: "billy", countryCode: "KR", langCode: "de" })) as ToolCallResult;
    assert.equal(
      result.content[0].text,
      `search_products failed: IKEA has no site for countryCode "KR" and langCode "de". ` +
        `Use the code of an IKEA market and a language of that site.`
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("a 404 from the stock endpoint is not reported as a missing site", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("Not Found", { status: 404 }));
  try {
    const result = (await callTool("check_store_stock", { itemNo: "20522046", storeId: "399" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^check_store_stock failed: HTTP 404 /);
    assert.ok(!result.content[0].text.includes("no site"));
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products answers the products and leaves out what is not one", async () => {
  const body = makeSearchResponse([{ type: "PRODUCT", product: null }, { type: "PRODUCT", product: makeSearchProduct() }, { type: "CONTENT", label: "…" }], 2);
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.notEqual(result.isError, true);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.total, 2);
    assert.equal(parsed.items.length, 1);
    assert.deepEqual(parsed.items[0].salesPrice, { amount: 79, currencyCode: "USD" });
    assert.equal(parsed.items[0].name, "BILLY");
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products gives each item the color and size IKEA sends, so variants can be told apart", async () => {
  const body = makeSearchResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    const item = JSON.parse(result.content[0].text).items[0];
    assert.equal(item.designText, "white");
    assert.equal(item.measureText, '31 1/2x11x79 1/2 "');
    assert.deepEqual(Object.keys(item).sort(), [
      "designText", "imageUrl", "itemNo", "measureText", "name", "numberOfVariants", "pipUrl", "ratingCount", "ratingValue",
      "salesPrice", "typeName", "variants",
    ]);
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products and get_product_details answer null for a color, size, rating or count that IKEA leaves out or sends as null", async () => {
  const { validDesignText, itemMeasureReferenceText, ratingValue, ratingCount, ...product } = makeSearchProduct();
  const otherColor = { itemNo: "40477340", salesPrice: product.salesPrice };
  const noText = { validDesignText: null, itemMeasureReferenceText: null };
  const leftOut = { ...product, gprDescription: { variants: [otherColor] } };
  const sentAsNull = { ...product, ...noText, ratingValue: null, ratingCount: null, gprDescription: { numberOfVariants: null, variants: [{ ...otherColor, ...noText }] } };
  for (const product of [leftOut, sentAsNull]) {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithProduct(product))));
    try {
      const search = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
      const details = (await callTool("get_product_details", { itemNo: "20522046" })) as ToolCallResult;
      for (const p of [JSON.parse(search.content[0].text).items[0], JSON.parse(details.content[0].text)]) {
        assert.deepEqual([p.designText, p.measureText, p.ratingValue, p.ratingCount, p.numberOfVariants], [null, null, null, null, null]);
        assert.deepEqual([p.variants[0].designText, p.variants[0].measureText], [null, null]);
      }
    } finally {
      fetchMock.mock.restore();
    }
  }
});

test("a product without a photo has a null imageUrl and does not fail the rest of the page", async () => {
  const { mainImageUrl, ...noPhoto } = makeSearchProduct();
  const body = makeSearchResponse([
    { type: "PRODUCT", product: makeSearchProduct() },
    { type: "PRODUCT", product: { ...noPhoto, itemNo: "00639146", itemNoGlobal: "00639146" } },
  ]);
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const search = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.notEqual(search.isError, true, search.content[0].text);
    assert.deepEqual(
      JSON.parse(search.content[0].text).items.map((i: { itemNo: string; imageUrl: string | null }) => [i.itemNo, i.imageUrl]),
      [["20522046", mainImageUrl], ["00639146", null]]
    );
    const details = (await callTool("get_product_details", { itemNo: "00639146" })) as ToolCallResult;
    assert.equal(JSON.parse(details.content[0].text).imageUrl, null);
  } finally {
    fetchMock.mock.restore();
  }
});

test("get_product_details still answers a search response in today's shape", async () => {
  const body = makeSearchResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("get_product_details", { itemNo: "20522046" })) as ToolCallResult;
    assert.notEqual(result.isError, true);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.name, "BILLY");
    assert.deepEqual(parsed.salesPrice, { amount: 79, currencyCode: "USD" });
    assert.equal(parsed.designText, "white");
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products and get_product_details list a product's other colors in variants, in IKEA's order", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithVariants())));
  const expected = [
    { itemNo: "40477340", designText: "black oak effect", measureText: '31 1/2x11x79 1/2 "', salesPrice: { amount: 89, currencyCode: "USD" } },
    { itemNo: "50508652", designText: "brown walnut effect", measureText: '31 1/2x11x79 1/2 "', salesPrice: { amount: 89, currencyCode: "USD" } },
  ];
  try {
    const search = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.deepEqual(JSON.parse(search.content[0].text).items[0].variants, expected);
    const details = (await callTool("get_product_details", { itemNo: "20522046" })) as ToolCallResult;
    assert.deepEqual(JSON.parse(details.content[0].text).variants, expected);
  } finally {
    fetchMock.mock.restore();
  }
});

// Trimmed from live answers of 2027-01-01. "previous" is written the way the country writes it.
const FAMILY_PRICE_KR = { currencyCode: "KRW", numeral: 80000, tag: "FAMILY_PRICE", previous: { prefix: "₩", wholeNumber: "89,900", separator: "", decimals: "", suffix: "" }, prevPriceLabel: "정가", validFrom: "2026-12-31", validTo: "2027-02-16" };
const FAMILY_PRICE_DE = { currencyCode: "EUR", numeral: 1099, tag: "FAMILY_PRICE", previous: { prefix: "", wholeNumber: "1.299", separator: ",", decimals: "99", suffix: "€" }, validTo: "2027-01-31" };
const OFFER_US = { currencyCode: "USD", numeral: 299, tag: "TIME_RESTRICTED_OFFER", previous: { prefix: "$", wholeNumber: "399", separator: ".", decimals: "00", suffix: "" }, validFrom: "2026-12-22", validTo: "2027-01-19" };

test("a price for IKEA Family members says so, with the price that everyone else pays, in items and in variants", async () => {
  const [oak] = makeSearchVariants();
  const product = { ...makeSearchProduct(), salesPrice: FAMILY_PRICE_KR, gprDescription: { numberOfVariants: 1, variants: [{ ...oak, salesPrice: FAMILY_PRICE_DE }] } };
  const { items } = await callStockTool("search_products", { query: "billy" }, searchBodyWithProduct(product));
  const details = await callStockTool("get_product_details", { itemNo: "20522046" }, searchBodyWithProduct(product));
  for (const p of [items[0], details]) {
    assert.deepEqual(p.salesPrice, { amount: 80000, currencyCode: "KRW", membersOnly: true, regularAmount: 89900, validTo: "2027-02-16" });
    assert.deepEqual(p.variants[0].salesPrice, { amount: 1099, currencyCode: "EUR", membersOnly: true, regularAmount: 1299.99, validTo: "2027-01-31" });
  }
});

test("a price says when it ends, or that stores ask less; any other price has only its amount and currency", async () => {
  const priceOf = async (salesPrice: object) =>
    (await callStockTool("search_products", { query: "billy" }, searchBodyWithProduct({ ...makeSearchProduct(), salesPrice }))).items[0].salesPrice;
  assert.deepEqual(await priceOf(OFFER_US), { amount: 299, currencyCode: "USD", regularAmount: 399, validTo: "2027-01-19" });
  const plain = { amount: 95, currencyCode: "USD" };
  const sent = { numeral: 95, currencyCode: "USD" };
  assert.deepEqual(await priceOf({ ...sent, tag: "LOWER_CURRENT_REGULAR_PRICE_IN_STORE" }), { ...plain, lowerInStore: true });
  // Everyone pays these, and the earlier price of NEW_LOWER_PRICE is gone for good.
  for (const tag of ["NONE", "NEW_PRODUCT", "NEW_LOWER_PRICE", "DISCONTINUED_PRODUCT"]) {
    assert.deepEqual(await priceOf({ ...sent, tag, previous: OFFER_US.previous, validTo: "2027-08-31" }), plain, tag);
  }
  assert.deepEqual(await priceOf({ ...sent, tag: "FAMILY_PRICE", previous: null, validTo: null }), { ...plain, membersOnly: true });
});

test("numberOfVariants is IKEA's count of the other colors, also when IKEA lists fewer of them", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithVariants(makeSearchVariants(), 17))));
  try {
    const search = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    const item = JSON.parse(search.content[0].text).items[0];
    assert.deepEqual([item.variants.length, item.numberOfVariants], [2, 17]);
    const details = (await callTool("get_product_details", { itemNo: "20522046" })) as ToolCallResult;
    assert.equal(JSON.parse(details.content[0].text).numberOfVariants, 17);
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products answers variants as an empty list when IKEA sends no other colors", async () => {
  const product = makeSearchProduct();
  for (const extra of [{}, { gprDescription: null }, { gprDescription: { numberOfVariants: 0 } }, { gprDescription: { numberOfVariants: 0, variants: [] } }]) {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithProduct({ ...product, ...extra }))));
    try {
      const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
      assert.deepEqual(JSON.parse(result.content[0].text).items[0].variants, [], JSON.stringify(extra));
    } finally {
      fetchMock.mock.restore();
    }
  }
});

test("get_product_details says that item numbers differ by country when the country's search has no such item", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeSearchResponse())));
  try {
    const result = (await callTool("get_product_details", { itemNo: "00522047", countryCode: "DE" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.equal(
      result.content[0].text,
      'get_product_details failed: IKEA has no item 00522047 for countryCode "DE". Item numbers differ by country: find the item with search_products and this countryCode.'
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("get_product_details still reports a failing IKEA API as one that may be unavailable", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("", { status: 500 }));
  try {
    const result = (await callTool("get_product_details", { itemNo: "00522047", countryCode: "DE" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^get_product_details failed: .*The IKEA API may be unavailable or may have changed; try again shortly\.$/);
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products answers a query with no results as an empty list", async () => {
  const body = makeSearchResponse([], 0);
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.notEqual(result.isError, true);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.total, 0);
    assert.deepEqual(parsed.items, []);
  } finally {
    fetchMock.mock.restore();
  }
});

function makeChangedStockResponse(): unknown {
  const base = makeStockResponse();
  const item = base.availabilities![0];
  return { ...base, availabilities: [{ ...item, buyingOption: { cashAndCarry: item.buyingOption.cashCarry } }] };
}

type ToolCallResult = { isError?: boolean; content: { text: string }[] };

test("callTool reports a changed stock response as a tool error instead of empty stock values", async () => {
  const body = makeChangedStockResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("check_store_stock", { itemNo: "20522046", storeId: "399" })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.equal(
      result.content[0].text,
      "check_store_stock failed: IKEA stock response changed: availabilities.0.buyingOption.cashCarry is missing. This server needs an update."
    );
  } finally {
    fetchMock.mock.restore();
  }
});

test("a changed stock response is not retried and does not leak the request URL", async () => {
  const body = makeChangedStockResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("check_store_stock", { itemNo: "20522046", storeId: "399" })) as ToolCallResult;
    assert.equal(fetchMock.mock.callCount(), 1);
    assert.ok(!result.content[0].text.includes("api.ingka.ikea.com"));
    assert.ok(!result.content[0].text.includes("Invalid input"));
  } finally {
    fetchMock.mock.restore();
  }
});

test("callTool reports a changed stock response on the multi-item path as a tool error", async () => {
  const body = makeChangedStockResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("check_multi_item_stock", { storeId: "399", itemNos: ["20522046"] })) as ToolCallResult;
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^check_multi_item_stock failed: IKEA stock response changed: /);
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

test("check_store_stock still answers a stock response in today's shape", async () => {
  const body = makeStockResponse();
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("check_store_stock", { itemNo: "20522046", storeId: "399" })) as ToolCallResult;
    assert.notEqual(result.isError, true);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.quantity, 42);
    assert.equal(parsed.availableForCashCarry, true);
  } finally {
    fetchMock.mock.restore();
  }
});

test("check_store_stock still answers a 405 store error as data", async () => {
  const body = makeStockResponse({ availabilities: null, errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }] });
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const result = (await callTool("check_store_stock", { itemNo: "20522046", storeId: "399" })) as ToolCallResult;
    assert.notEqual(result.isError, true);
    const parsed = JSON.parse(result.content[0].text);
    assert.equal(parsed.quantity, null);
    assert.equal(parsed.errors[0].meaning, "store ID does not exist");
  } finally {
    fetchMock.mock.restore();
  }
});

// ── list_stores handler and tool schemas ──────────────────────────────────────

async function listStores(args: Record<string, unknown>) {
  return (await answerOf("list_stores", args)) as { stores: { storeId: string; storeLabel: string; countryCode: string }[] };
}

test("list_stores — countryCode NO returns the eight Norwegian stores", async () => {
  const { stores } = await listStores({ countryCode: "NO" });
  assert.deepEqual(stores.map((s) => s.storeId), ["007", "091", "095", "126", "371", "390", "441", "1352"]);
  assert.ok(stores.every((s) => s.countryCode === "NO"));
  assert.equal(stores[2].storeLabel, "095 (Furuset, Oslo, NO)");
});

test("list_stores — countryCode KR returns the six Korean stores", async () => {
  const { stores } = await listStores({ countryCode: "kr" });
  assert.deepEqual(stores.map((s) => s.storeId), ["373", "522", "582", "602", "726", "1358"]);
  assert.ok(stores.every((s) => s.countryCode === "KR"));
  assert.equal(stores[1].storeLabel, "522 (Goyang, Seoul, KR)");
});

test("list_stores — no filter returns every store with correct country tags", async () => {
  const { stores } = await listStores({});
  assert.equal(stores.length, 480);
  assert.equal(stores.filter((s) => s.countryCode === "US").length, 61);
  assert.equal(stores.filter((s) => s.countryCode === "CA").length, 16);
  assert.equal(stores.filter((s) => s.countryCode === "NO").length, 8);
  assert.equal(stores.filter((s) => s.countryCode === "KR").length, 6);
  assert.equal(stores.filter((s) => s.countryCode === "GB").length, 26);
  assert.equal(stores.filter((s) => s.countryCode === "IE").length, 2);
  assert.equal(stores.filter((s) => s.countryCode === "AU").length, 10);
  assert.equal(stores.filter((s) => s.countryCode === "DE").length, 55);
  assert.equal(stores.filter((s) => s.countryCode === "FR").length, 38);
  assert.equal(stores.filter((s) => s.countryCode === "IT").length, 25);
  assert.equal(stores.filter((s) => s.countryCode === "SE").length, 22);
  assert.equal(stores.filter((s) => s.countryCode === "ES").length, 23);
  assert.equal(stores.filter((s) => s.countryCode === "NL").length, 13);
  assert.equal(stores.filter((s) => s.countryCode === "PL").length, 13);
  assert.equal(stores.filter((s) => s.countryCode === "DK").length, 6);
  assert.equal(stores.filter((s) => s.countryCode === "FI").length, 6);
  assert.equal(stores.filter((s) => s.countryCode === "JP").length, 12);
  assert.equal(stores.filter((s) => s.countryCode === "CZ").length, 4);
  const added = { AT: 8, BE: 8, CH: 10, PT: 6, HU: 3, SK: 1, SI: 1, HR: 1, RS: 1, RO: 4, EE: 1, LV: 1,
    LT: 1, IN: 8, CN: 34, SG: 3, MY: 5, TH: 3, PH: 2, NZ: 1, MX: 3, CL: 2, CO: 3, AE: 4,
    SA: 5, KW: 2, QA: 1, BH: 1, OM: 1, JO: 1, EG: 2, MA: 2, IL: 5 };
  for (const [cc, count] of Object.entries(added)) assert.equal(stores.filter((s) => s.countryCode === cc).length, count, cc);
  for (const cc of COUNTRY_CODES) {
    assert.equal(stores.filter((s) => s.countryCode === cc).length, storeIdsByCountry(cc).length, cc);
  }
  assert.equal(stores.find((s) => s.storeId === "149")?.countryCode, "CA");
  assert.equal(stores.find((s) => s.storeId === "399")?.countryCode, "US");
});

test("list_stores — countryCode CA returns the 16 Canadian stores", async () => {
  const { stores } = await listStores({ countryCode: "ca" });
  assert.equal(stores.length, 16);
  assert.ok(stores.every((s) => s.countryCode === "CA"));
});

test("tool schemas — every countryCode lists every country", () => {
  assert.ok(COUNTRY_CODES.includes("KR"));
  for (const tool of [listStoresTool, compareStoreStockTool, findBestStoreForItemTool, findBestStoreForCartTool, findNearbyStoresTool]) {
    const prop = (tool.inputSchema.properties as unknown as Record<string, { enum?: string[] }>).countryCode;
    assert.deepEqual(prop.enum, [...COUNTRY_CODES], `${tool.name} countryCode enum`);
  }
  for (const tool of [searchProductsTool, getProductDetailsTool]) {
    const props = tool.inputSchema.properties as unknown as Record<string, { description?: string }>;
    for (const cc of COUNTRY_CODES) assert.match(props.countryCode.description ?? "", new RegExp(`\\b${cc}\\b`), `${tool.name} countryCode names ${cc}`);
  }
});

test("tool schemas — search tools document the langCode default and no longer hardcode en", () => {
  for (const tool of [searchProductsTool, getProductDetailsTool]) {
    const props = tool.inputSchema.properties as unknown as Record<string, { default?: unknown; description?: string }>;
    assert.equal(props.langCode.default, undefined, `${tool.name} langCode default`);
    // Each country sits in the clause of its own language: "en for US, CA and GB, no for NO".
    for (const cc of COUNTRY_CODES) {
      const clause = new RegExp(`\\b${DEFAULT_LANG_CODE[cc]} for (?:[A-Z]{2}(?:, | and ))*${cc}\\b`);
      assert.match(props.langCode.description ?? "", clause, `${tool.name} langCode description names ${cc}`);
    }
    assert.equal(props.countryCode.default, "US", `${tool.name} countryCode default`);
  }
});

// ── Tool errors, annotations, request timeout ────────────────────────────────

test("callTool returns invalid input as a tool error that names the field", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("{}"));
  try {
    const result = (await callTool("search_products", {})) as { isError?: boolean; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^Invalid input for search_products: query: /);
    assert.equal(fetchMock.mock.callCount(), 0, "invalid input must not reach the IKEA API");
  } finally {
    fetchMock.mock.restore();
  }
});

test("callTool returns an upstream failure as a tool error, not a thrown exception", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("nope", { status: 403, statusText: "Forbidden" }));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as { isError?: boolean; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^search_products failed: HTTP 403 Forbidden/);
  } finally {
    fetchMock.mock.restore();
  }
});

test("toToolError reports a timeout without leaking the request URL", () => {
  const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
  const result = toToolError("check_store_stock", timeout);
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, "check_store_stock failed: the IKEA API did not answer in time. Try again shortly.");
});

test("toToolError lists every invalid field of a zod error", () => {
  const err = new ZodError([
    { code: "custom", path: ["items", 0, "itemNo"], message: "bad item number" },
    { code: "custom", path: [], message: "storeIds or countryCode is required" },
  ]);
  assert.equal(
    toToolError("find_best_store_for_cart", err).content[0].text,
    "Invalid input for find_best_store_for_cart: items.0.itemNo: bad item number; input: storeIds or countryCode is required. Fix the arguments and call the tool again."
  );
});

function missingCashCarry(): ZodError {
  return new ZodError([
    { code: "invalid_type", expected: "object", path: ["availabilities", 0, "buyingOption", "cashCarry"], message: "Invalid input: expected object, received undefined" },
  ]);
}

test("UpstreamShapeError names the endpoint kind and the missing field", () => {
  const cause = missingCashCarry();
  const err = new UpstreamShapeError("stock", cause);
  assert.equal(err.message, "IKEA stock response changed: availabilities.0.buyingOption.cashCarry is missing");
  assert.equal(err.name, "UpstreamShapeError");
  assert.equal(err.cause, cause);
  assert.ok(err instanceof Error);
});

test("UpstreamShapeError reports only the first failing field", () => {
  const cause = new ZodError([
    { code: "invalid_type", expected: "array", path: ["availabilities"], message: "Invalid input: expected array, received undefined" },
    { code: "custom", path: ["errors"], message: "bad errors" },
  ]);
  assert.equal(new UpstreamShapeError("stock", cause).message, "IKEA stock response changed: availabilities is missing");
});

test("UpstreamShapeError still reports a changed response when the ZodError has no issues", () => {
  const cause = new ZodError([]);
  const err = new UpstreamShapeError("stock", cause);
  assert.equal(err.message, "IKEA stock response changed: response does not match the expected shape");
  assert.equal(err.cause, cause);
  assert.equal(
    toToolError("check_store_stock", err).content[0].text,
    "check_store_stock failed: IKEA stock response changed: response does not match the expected shape. This server needs an update."
  );
});

test("toToolError still reports a ZodError from tool input as invalid input", () => {
  const err = new ZodError([{ code: "custom", path: ["itemNo"], message: "bad item number" }]);
  assert.match(toToolError("check_store_stock", err).content[0].text, /^Invalid input for check_store_stock: itemNo: bad item number/);
});

test("every listed tool is annotated read-only with a title; only the catalog tools are closed-world", () => {
  const listed = listTools();
  assert.equal(listed.length, 12);
  for (const tool of listed) {
    assert.ok(tool.title, `${tool.name} has a title`);
    assert.equal(tool.annotations.title, tool.title);
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
    assert.equal(tool.annotations.openWorldHint, !["list_stores", "find_nearby_stores"].includes(tool.name), tool.name);
  }
});

test("every argument of every tool has a description", () => {
  type Schema = { description?: string; properties?: Record<string, Schema>; items?: Schema };
  const undescribed = ({ properties = {} }: Schema, path: string): string[] =>
    Object.entries(properties).flatMap(([key, value]) => [
      ...(value.description ? [] : [`${path}.${key}`]),
      ...undescribed(value, `${path}.${key}`),
      ...undescribed(value.items ?? {}, `${path}.${key}[]`),
    ]);
  assert.deepEqual(listTools().flatMap((tool) => undescribed(tool.inputSchema as Schema, tool.name)), []);
});

test("fetchJson gives every request a timeout signal", async () => {
  let signal: AbortSignal | undefined;
  const fetchMock = mock.method(globalThis, "fetch", async (_url: unknown, init?: RequestInit) => {
    signal = init?.signal ?? undefined;
    return new Response("{}");
  });
  try {
    await fetchJson("https://example.invalid/x");
    assert.ok(signal instanceof AbortSignal, "fetch was called with an AbortSignal");
    assert.equal(REQUEST_TIMEOUT_MS, 10_000);
  } finally {
    fetchMock.mock.restore();
  }
});

test("fetchJson cuts a request off when the time of the call runs out", async () => {
  const fetchMock = mock.method(
    globalThis,
    "fetch",
    (_url: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        const connection = setInterval(() => {}, 1_000); // an open connection keeps the process running; the timer of the signal does not
        init.signal!.addEventListener("abort", () => {
          clearInterval(connection);
          reject(init.signal!.reason);
        });
      })
  );
  try {
    const start = Date.now();
    await assert.rejects(() => fetchJson("https://example.invalid/x", {}, () => start + 50 - Date.now()), { name: "TimeoutError" });
    assert.ok(Date.now() - start < 1_000);
  } finally {
    fetchMock.mock.restore();
  }
});

test("fetchJson waits as long as Retry-After asks, but not past the time of the call", { timeout: 5_000 }, async () => {
  const cases = [
    { retryAfter: "0.05", requests: 2 }, // well under the usual half second
    { retryAfter: "120", requests: 1 },
  ];
  for (const { retryAfter, requests } of cases) {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response("slow down", { status: 429, statusText: "Too Many Requests", headers: { "Retry-After": retryAfter } }));
    try {
      const start = performance.now();
      await assert.rejects(() => fetchJson("https://example.invalid/x"), /^Error: HTTP 429 Too Many Requests/);
      assert.ok(performance.now() - start < 400, `Retry-After: ${retryAfter}`);
      assert.equal(fetchMock.mock.callCount(), requests);
    } finally {
      fetchMock.mock.restore();
    }
  }
});

// ── Distance search ───────────────────────────────────────────────────────────

const TORONTO = { lat: 43.6532, lon: -79.3832 };
const OSLO = { lat: 59.9139, lon: 10.7522 };
const SEOUL = { lat: 37.57, lon: 126.98 };

test("distanceKm matches a known city pair within one percent", () => {
  // Toronto to Montreal city centres: about 504 km great-circle.
  const km = distanceKm(TORONTO, { lat: 45.5019, lon: -73.5674 });
  assert.ok(Math.abs(km - 504) < 5, `got ${km}`);
  assert.equal(distanceKm(TORONTO, TORONTO), 0);
});

test("every coordinate belongs to a catalog store and is a plausible place for its country", () => {
  const box = { US: [18, 72, -170, -66], CA: [41, 70, -141, -52], NO: [57, 72, 4, 32], KR: [33, 39, 124, 132],
    GB: [49.8, 60.9, -8.7, 1.8], IE: [51.3, 55.5, -10.7, -5.9], AU: [-44, -10, 112, 154],
    DE: [47.2, 55.1, 5.8, 15.1], FR: [41.3, 51.2, -5.2, 9.6], IT: [36.6, 47.1, 6.6, 18.6], SE: [55.3, 69.1, 10.9, 24.2],
    ES: [35.9, 43.8, -9.4, 4.4], NL: [50.7, 53.6, 3.3, 7.3], PL: [49.0, 54.9, 14.1, 24.2], DK: [54.5, 57.8, 8.0, 15.2],
    FI: [59.7, 70.1, 20.5, 31.6], JP: [24.0, 45.6, 122.9, 145.9], CZ: [48.5, 51.1, 12.0, 18.9],
    AT: [46.3, 49.1, 9.5, 17.2], BE: [49.4, 51.6, 2.5, 6.5], CH: [45.8, 47.9, 5.9, 10.5],
    PT: [36.9, 42.2, -9.6, -6.1], HU: [45.7, 48.6, 16.1, 22.9], SK: [47.7, 49.7, 16.8, 22.6],
    SI: [45.4, 46.9, 13.3, 16.7], HR: [42.3, 46.6, 13.4, 19.5], RS: [42.2, 46.2, 18.8, 23.1],
    RO: [43.6, 48.3, 20.2, 29.8], EE: [57.5, 59.8, 21.7, 28.3], LV: [55.6, 58.1, 20.9, 28.3],
    LT: [53.8, 56.5, 20.9, 26.9], IN: [8, 35.5, 68.1, 97.4], CN: [18.1, 53.6, 73.5, 134.8],
    SG: [1.1, 1.5, 103.6, 104.1], MY: [0.8, 7.4, 99.6, 119.3], TH: [5.6, 20.5, 97.3, 105.7],
    PH: [4.6, 21.2, 116.9, 126.7], NZ: [-47.3, -34.3, 166.4, 178.6], MX: [14.5, 32.8, -118.5, -86.7],
    CL: [-56, -17.5, -75.7, -66.4], CO: [-4.3, 12.6, -79.1, -66.8], AE: [22.6, 26.1, 51.5, 56.4],
    SA: [16.3, 32.2, 34.5, 55.7], KW: [28.5, 30.1, 46.5, 48.5], QA: [24.4, 26.2, 50.7, 51.7],
    BH: [25.7, 26.4, 50.3, 50.8], OM: [16.6, 26.5, 51.9, 59.9], JO: [29.1, 33.4, 34.9, 39.3],
    EG: [22, 31.7, 24.7, 36.9], MA: [27.6, 36, -13.2, -1], IL: [29.4, 33.4, 34.2, 35.9],
  } as const;
  for (const [storeId, at] of Object.entries(STORE_COORDINATES)) {
    const country = storeCountry(storeId);
    assert.ok(country, `${storeId} is in the catalog`);
    const [south, north, west, east] = box[country!];
    assert.ok(at.lat >= south && at.lat <= north && at.lon >= west && at.lon <= east, `${storeId} (${country}) at ${at.lat},${at.lon}`);
  }
});

test("nearestStores returns the closest stores first and respects country, limit and radius", () => {
  const near = nearestStores(TORONTO, { limit: 3 });
  assert.equal(near.length, 3);
  assert.ok(near.every((s) => s.countryCode === "CA"), "the three closest stores to Toronto are Canadian");
  assert.ok(near[0].distanceKm <= near[1].distanceKm && near[1].distanceKm <= near[2].distanceKm);
  assert.ok(near[0].distanceKm < 30, `closest store to downtown Toronto is in the city, got ${near[0].distanceKm} km`);

  assert.ok(nearestStores(TORONTO, { limit: 5, countryCode: "US" }).every((s) => s.countryCode === "US"));
  assert.deepEqual(nearestStores(OSLO, { limit: 20, maxDistanceKm: 30 }).map((s) => s.countryCode), ["NO", "NO"]);
  assert.deepEqual(nearestStores(SEOUL, { limit: 4 }).map((s) => s.countryCode), ["KR", "KR", "KR", "KR"]);
  assert.deepEqual(nearestStores(TORONTO, { limit: 5, maxDistanceKm: 0.001 }), []);
});

test("find_nearby_stores answers from the catalog without calling IKEA", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("{}"));
  try {
    const out = await answerOf("find_nearby_stores", { latitude: OSLO.lat, longitude: OSLO.lon, maxResults: 2 });
    assert.equal(out.stores.length, 2);
    assert.match(out.stores[0].storeLabel, /NO\)$/);
    assert.equal(typeof out.stores[0].distanceKm, "number");
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
  await assert.rejects(() => findNearbyStoresTool.handler({ latitude: 91, longitude: 0 }));
});

const NO_PLACE =
  "Say where to look: pass near (a latitude and longitude), countryCode or storeIds. Item numbers differ by country, so a search of every store is not supported";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("resolveTargets: storeIds win, then near, then countryCode, and a call with none of them is rejected", () => {
  const near = { latitude: TORONTO.lat, longitude: TORONTO.lon };
  assert.deepEqual(resolveTargets({ storeIds: ["399"], near, countryCode: "NO", nearestStores: 5 }).storeIds, ["399"]);

  const byNear = resolveTargets({ near, nearestStores: 4 });
  assert.equal(byNear.storeIds.length, 4);
  assert.equal(byNear.distances.size, 4);
  assert.ok(byNear.storeIds.every((id) => storeCountry(id) === "CA"));

  const nearInCountry = resolveTargets({ near, countryCode: "US", nearestStores: 3 });
  assert.ok(nearInCountry.storeIds.every((id) => storeCountry(id) === "US"));

  assert.deepEqual(resolveTargets({ countryCode: "NO", nearestStores: 5 }).storeIds, storeIdsByCountry("NO"));
  assert.throws(() => FindBestStoreInput.parse({ itemNo: "20522046" }), new RegExp(escapeRegExp(NO_PLACE)));
  assert.throws(() => FindBestStoreForCartInput.parse({ items: [{ itemNo: "20522046" }] }), new RegExp(escapeRegExp(NO_PLACE)));
});

test("the ranking tools reject a call that names no place, say how to fix it, and ask IKEA nothing", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const calls: [string, object][] = [
      ["find_best_store_for_item", { itemNo: "20522046" }],
      ["find_best_store_for_cart", { items: [{ itemNo: "20522046" }] }],
    ];
    for (const [name, args] of calls) {
      const result = (await callTool(name, args)) as { isError?: boolean; content: { text: string }[] };
      assert.equal(result.isError, true, name);
      assert.equal(result.content[0].text, `Invalid input for ${name}: input: ${NO_PLACE}. Fix the arguments and call the tool again.`);
    }
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("tool schemas — the ranking tools say a place is required, and no tool has anyOf or oneOf at the top level", () => {
  for (const tool of [findBestStoreForItemTool, findBestStoreForCartTool]) {
    assert.match(tool.description, /needs near, countryCode or storeIds/, tool.name);
  }
  for (const { name, inputSchema } of listTools()) {
    const schema = inputSchema as Record<string, unknown>;
    assert.equal(schema.anyOf ?? schema.oneOf ?? schema.allOf, undefined, name);
  }
});

/** Every value under a key, at any depth, in the input schemas that the tools list. */
function listedInputs(key: string) {
  const values: any[] = [];
  JSON.stringify(listTools().map((tool) => tool.inputSchema), (name, value) => {
    if (name === key) values.push(value);
    return value;
  });
  return values;
}

test("every tool that takes an item number says how many digits it has, and the server takes those and no others", () => {
  const itemNos = [...listedInputs("itemNo"), ...listedInputs("itemNos").map((list) => list.items)];
  assert.ok(itemNos.length > 0);
  for (const { description } of itemNos) assert.match(description, /6 to 9 digits/);
  const taken = ["12345", "123456", "123.456.789", "1234567890"].map((itemNo) => CheckStoreStockInput.safeParse({ itemNo, storeId: "256" }).success);
  assert.deepEqual(taken, [false, true, true, false]);
});

// llama.cpp makes a grammar from the patterns of the tools that a chat request offers. Before build b10533 (August 2026) it could not read \d.
test("no listed pattern has a shorthand such as \\d", () => {
  const patterns = listedInputs("pattern");
  assert.ok(patterns.length > 0);
  assert.deepEqual(patterns.filter((pattern) => /\\[a-z]/i.test(pattern)), []);
});

test("a client that checks a country code against the listed schema takes and refuses what the server does", () => {
  for (const [tool, input, args] of [
    [searchProductsTool, SearchProductsInput, { query: "billy" }],
    [getProductDetailsTool, GetProductDetailsInput, { itemNo: "20522046" }],
  ] as const) {
    const fitsList = new AjvJsonSchemaValidator().getValidator(tool.inputSchema as JsonSchemaType);
    for (const [countryCode, answer] of [["CZ", "CZ"], ["cz", "CZ"], ["CZE", undefined], ["C1", undefined]]) {
      assert.equal(input.safeParse({ ...args, countryCode }).data?.countryCode, answer, `${tool.name} ${countryCode}`);
      assert.equal(fitsList({ ...args, countryCode }).valid, answer !== undefined, `${tool.name} lists ${countryCode}`);
    }
  }
});

test("an item number, store ID, country or language that cannot exist is refused before IKEA is asked, and the error says what fits", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  const itemNo = "20522046";
  const items = [{ itemNo }];
  const storeId = "must be a store ID in digits, such as 026. list_stores and find_nearby_stores give them";
  const item = "must be an item number of 6 to 9 digits, such as 20522046. search_products gives them";
  const country = "countryCode: must be two letters, such as US";
  const language = "langCode: must be two letters, such as en";
  const calls: [string, object, string][] = [
    ["check_store_stock", { itemNo: "12345", storeId: "256" }, `itemNo: ${item}`],
    ["check_multi_item_stock", { itemNos: [itemNo, "BILLY"], storeId: "256" }, `itemNos.1: ${item}`],
    ["find_best_store_for_cart", { items: [{ itemNo: "1234567890" }], storeIds: ["256"] }, `items.0.itemNo: ${item}`],
    ["check_store_stock", { itemNo, storeId: "256/x" }, `storeId: ${storeId}`],
    ["check_multi_item_stock", { itemNos: [itemNo], storeId: "6" }, `storeId: ${storeId}`],
    ["check_cart_availability", { items, storeId: "" }, `storeId: ${storeId}`],
    ["compare_store_stock", { itemNo, storeIds: ["256", "Etobicoke"] }, `storeIds.1: ${storeId}`],
    ["find_best_store_for_item", { itemNo, storeIds: ["256?"] }, `storeIds.0: ${storeId}`],
    ["find_best_store_for_cart", { items, storeIds: ["123456"] }, `storeIds.0: ${storeId}`],
    ["search_products", { query: "billy", countryCode: "U/" }, country],
    ["search_products", { query: "billy", langCode: "e?" }, language],
    ["get_product_details", { itemNo, countryCode: "12" }, country],
    ["get_product_details", { itemNo, langCode: ".." }, language],
  ];
  try {
    for (const [name, args, message] of calls) {
      const result = (await callTool(name, args)) as ToolCallResult;
      assert.equal(result.isError, true, `${name} ${JSON.stringify(args)}`);
      assert.equal(result.content[0].text, `Invalid input for ${name}: ${message}. Fix the arguments and call the tool again.`);
    }
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("the ranking tools refuse a list of no stores, which countryCode does not fill in, and a list of over 100", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  const lists: [string[], RegExp][] = [
    [[], /: storeIds: Too small: expected array to have >=1 items/],
    [allStoreIds().slice(0, 101), /: storeIds: Too big: expected array to have <=100 items/],
  ];
  try {
    for (const [storeIds, message] of lists) {
      for (const [name, what] of [["find_best_store_for_item", { itemNo: "20522046" }], ["find_best_store_for_cart", { items: [{ itemNo: "20522046" }] }]] as const) {
        const result = (await callTool(name, { ...what, storeIds, countryCode: "CA" })) as ToolCallResult;
        assert.equal(result.isError, true, `${name} with ${storeIds.length} stores`);
        assert.match(result.content[0].text, message);
      }
    }
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("the stock tools take the ID of every store in the catalog, spaces around it included", () => {
  for (const storeId of allStoreIds()) {
    assert.equal(CheckStoreStockInput.parse({ itemNo: "20522046", storeId: ` ${storeId} ` }).storeId, storeId);
  }
});

test("check_store_stock does not list countryCode, which has no effect, and still answers a call that passes it", async () => {
  assert.deepEqual(Object.keys(checkStoreStockTool.inputSchema.properties ?? {}), ["itemNo", "storeId"]);
  const out = await callStockTool("check_store_stock", { itemNo: "20522046", storeId: "256", countryCode: "CA" }, makeStockResponse());
  assert.equal(out.quantity, 42);
});

test("every tool advertises as required exactly the parameters that a call cannot leave out", async () => {
  for (const { name, inputSchema } of listTools()) {
    const advertised = (inputSchema as { required?: readonly string[] }).required ?? [];
    const answer = (await callTool(name, {})).content[0].text;
    assert.deepEqual([...advertised].sort(), [...answer.matchAll(/(\w+): Required/g)].map((m) => m[1]).sort(), name);
  }
});

// One answer per store: the ranked rows, the store below the maxResults cut, and one store for each reason to leave a store out.
const NOT_AVAILABLE_ZERO = withRange(true, 0); // what store 602 (Busan) answered for 00522047 on 2026-12-03
NOT_AVAILABLE_ZERO.availabilities![0].availableForCashCarry = false;
const ANSWER_BY_STORE: Record<string, unknown> = {
  "256": makeStockResponse(),
  "149": withRange(true, 10),
  "999": { availabilities: null, errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }], timestamp: "t" },
  "026": { availabilities: [], errors: [{ code: 404, message: "Not found" }], timestamp: "t" },
  "921": withRange(false),
  "399": { availabilities: [], timestamp: "t" },
  "602": NOT_AVAILABLE_ZERO,
  "216": withRange(true, 2),
  "039": { availabilities: [], errors: [{ code: 500, message: "Internal Server Error" }], timestamp: "t" },
};

test("find_best_store_for_item says why each store it searched is not ranked, in the order it searched them", async () => {
  const storeIds = ["256", "149", "999", "026", "921", "399", "602", "216", "039"];
  const out = await callStockTool(
    "find_best_store_for_item",
    { itemNo: "20522046", storeIds, minQuantity: 5, maxResults: 1 },
    (id: string) => ANSWER_BY_STORE[id]
  );
  assert.deepEqual(Object.keys(out), ["stores", "searched", "leftOut"]);
  assert.deepEqual(out.stores, [
    { storeId: "256", storeLabel: storeLabel("256"), availableForCashCarry: true, quantity: 42, messageType: "HIGH_IN_STOCK" },
  ]);
  assert.equal(out.searched, 9);
  const reasons: [string, string][] = [
    ["999", "unknown_store"],
    ["026", "not_stocked"],
    ["921", "not_sold_here"],
    ["399", "no_quantity"],
    ["602", "no_quantity"],
    ["216", "below_min_quantity"],
    ["039", "store_error"],
  ];
  assert.deepEqual(out.leftOut, reasons.map(([storeId, reason]) => ({ storeId, storeLabel: storeLabel(storeId) ?? storeId, reason })));
  assert.equal(out.searched - out.stores.length - out.leftOut.length, 1, "149 qualified and fell below the maxResults cut");
});

const RESTOCK_ROW = { earliestDate: "2026-12-03", latestDate: "2026-12-03", quantity: 10, reliability: "HIGH" };

test("find_best_store_for_item says when IKEA expects more at a store that has too few", async () => {
  const stock: Record<string, unknown> = {
    "399": { availabilities: [withRestocks("20522046", 0, [RESTOCK_TOMORROW])], timestamp: "t" },
    "256": { availabilities: [withRestocks("20522046", 2, [RESTOCK_TOMORROW])], timestamp: "t" },
    "149": { availabilities: [withRestocks("20522046", 9, [RESTOCK_TOMORROW])], timestamp: "t" },
    "026": { availabilities: [withRestocks("20522046", 1, [])], timestamp: "t" },
  };
  const out = await callStockTool("find_best_store_for_item", { itemNo: "20522046", storeIds: ["399", "256", "149", "026"], minQuantity: 5 }, (id: string) => stock[id]);
  assert.deepEqual(out.stores.map((s: object) => "restocks" in s), [false]);
  assert.deepEqual(
    out.leftOut.map((s: { storeId: string; reason: string; restocks?: object[] }) => [s.storeId, s.reason, s.restocks]),
    [["399", "below_min_quantity", [RESTOCK_ROW]], ["256", "below_min_quantity", [RESTOCK_ROW]], ["026", "below_min_quantity", undefined]]
  );
  const soldOut = withRestocks("20522046", 0, [RESTOCK_TOMORROW]);
  const none = await callStockTool("find_best_store_for_item", { itemNo: "20522046", storeIds: ["399"] }, { availabilities: [{ ...soldOut, availableForCashCarry: false }], timestamp: "t" });
  assert.deepEqual(none.leftOut, [{ storeId: "399", storeLabel: storeLabel("399"), reason: "no_quantity", restocks: [RESTOCK_ROW] }]);
});

test("the shopping list tools say when IKEA expects more of an item that the store has too few of", async () => {
  const body = { availabilities: [withRestocks("20522046", 2, [RESTOCK_TOMORROW]), withRestocks("40477340", 2, [])], timestamp: "t" };
  const items = [{ itemNo: "20522046", quantity: 3 }, { itemNo: "40477340", quantity: 3 }];
  const check = await callStockTool("check_cart_availability", { storeId: "256", items }, body);
  const best = await callStockTool("find_best_store_for_cart", { storeIds: ["256"], items }, body);
  for (const rows of [check.items, best.stores[0].items]) {
    assert.deepEqual(rows.map((i: { restocks?: object[] }) => i.restocks), [[RESTOCK_ROW], undefined]);
  }
  const enough = await callStockTool("check_cart_availability", { storeId: "256", items: [{ itemNo: "20522046", quantity: 2 }] }, body);
  assert.ok(!("restocks" in enough.items[0]));
});

// Trimmed from live answers of 2027-01-01.
const deliveryRow = (itemNo: string, homeDelivery: boolean, clickCollect?: boolean) => ({
  availableForHomeDelivery: homeDelivery,
  ...(clickCollect === undefined ? {} : { availableForClickCollect: clickCollect }),
  buyingOption: { homeDelivery: { range: { inRange: homeDelivery } } },
  classUnitKey: { classUnitCode: "US", classUnitType: "RU" },
  itemKey: { itemNo, itemType: "ART" },
});

test("check_delivery answers for the country, and keeps apart what IKEA does not sell there and what it did not say", async () => {
  const asked: string[] = [];
  const body = {
    availabilities: [deliveryRow("10270478", false, true), deliveryRow("20522046", true, true), deliveryRow("00415599", true)],
    errors: [{ code: 404, details: { classUnitCode: "US", classUnitType: "RU", itemNo: "00263850" }, message: "Not found" }],
  };
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => (asked.push(String(url)), new Response(JSON.stringify(body))));
  try {
    const out = await answerOf("check_delivery", { countryCode: "us", itemNos: ["20522046", "10270478", "00415599", "00263850", "40477340"] });
    assert.deepEqual(out, {
      countryCode: "US",
      items: [
        { itemNo: "20522046", sold: true, homeDelivery: true, clickCollect: true },
        { itemNo: "10270478", sold: true, homeDelivery: false, clickCollect: true },
        { itemNo: "00415599", sold: true, homeDelivery: true, clickCollect: null },
        { itemNo: "00263850", sold: false, homeDelivery: false, clickCollect: false },
        { itemNo: "40477340", sold: null, homeDelivery: null, clickCollect: null },
      ],
    });
    assert.equal(asked.length, 1);
    assert.match(asked[0], /\/ru\/us\?itemNos=[\d,]+$/, "without the rows of every store");
  } finally {
    fetchMock.mock.restore();
  }
});

test("check_delivery does not pass on IKEA's answer for Israel, where it says no for every item", async () => {
  const body = { availabilities: [deliveryRow("20522046", false)], errors: [{ code: 404, details: { itemNo: "00263850" }, message: "Not found" }] };
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
  try {
    const out = await answerOf("check_delivery", { countryCode: "IL", itemNos: ["20522046", "00263850"] });
    assert.deepEqual(out.items, [
      { itemNo: "20522046", sold: true, homeDelivery: null, clickCollect: null },
      { itemNo: "00263850", sold: false, homeDelivery: false, clickCollect: false },
    ]);
  } finally {
    fetchMock.mock.restore();
  }
});

test("check_delivery needs a country, and reports an answer in another shape", async () => {
  const missing = (await callTool("check_delivery", { itemNos: ["20522046"] })) as ToolCallResult;
  assert.equal(missing.content[0].text, "Invalid input for check_delivery: countryCode: Required. Fix the arguments and call the tool again.");
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ timestamp: "t" })));
  try {
    const changed = (await callTool("check_delivery", { itemNos: ["20522046"], countryCode: "US" })) as ToolCallResult;
    assert.match(changed.content[0].text, /^check_delivery failed: IKEA stock response changed: /);
  } finally {
    fetchMock.mock.restore();
  }
});

// ── the same item twice ───────────────────────────────────────────────────────

test("an item that is asked for twice goes to IKEA once, which refuses a request that repeats one", async () => {
  const asked: string[] = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => {
    asked.push(new URL(String(url)).searchParams.get("itemNos")!);
    return new Response(JSON.stringify(makeStockResponse())); // 42 of 20522046
  });
  try {
    const rows = await answerOf("check_multi_item_stock", { storeId: "256", itemNos: ["20522046", "205.220.46"] });
    assert.deepEqual(rows.map((r: { itemNo: string; quantity: number }) => [r.itemNo, r.quantity]), [["20522046", 42], ["20522046", 42]]);

    const items = [{ itemNo: "20522046", quantity: 30 }, { itemNo: "205.220.46", quantity: 20 }];
    const cart = await answerOf("check_cart_availability", { storeId: "256", items });
    assert.equal(cart.allSufficient, false, "42 is enough for 30 and for 20, but not for both");
    assert.deepEqual(cart.items.map((i: { quantity: number; inStock: number }) => [i.quantity, i.inStock]), [[50, 42]]);

    const best = await answerOf("find_best_store_for_cart", { storeIds: ["256"], items });
    assert.equal(best.stores[0].totalCount, 1);
    assert.deepEqual(asked, ["20522046", "20522046", "20522046"]);
  } finally {
    fetchMock.mock.restore();
  }
});

// ── search filters ────────────────────────────────────────────────────────────

async function searchUrl(args: object): Promise<URL> {
  const asked: string[] = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => (asked.push(String(url)), new Response(JSON.stringify(searchBodyWithProduct(makeSearchProduct())))));
  try {
    const result = (await callTool("search_products", args)) as ToolCallResult;
    assert.notEqual(result.isError, true, result.content[0].text);
    assert.equal(asked.length, 1);
    return new URL(asked[0]);
  } finally {
    fetchMock.mock.restore();
  }
}

test("search_products passes the store, the price range and the order on to IKEA's search", async () => {
  const plain = await searchUrl({ query: "desk & chair" });
  assert.equal(plain.search, "?q=desk%20%26%20chair&size=10", "nothing more without them");

  const all = await searchUrl({ query: "책상", countryCode: "KR", storeId: "522", minPrice: 50000, maxPrice: 150000, sortBy: "lowestPrice" });
  assert.equal(all.pathname, "/KR/ko/search-result-page");
  assert.deepEqual(Object.fromEntries(all.searchParams), {
    q: "책상",
    size: "10",
    store: "522",
    "f-availability": "AVAILABLE_IN_STORE",
    "f-price-buckets": "PRICE_5000000_15000001",
    sort: "PRICE_LOW_TO_HIGH",
  });

  const range = async (args: object) => (await searchUrl({ query: "desk", ...args })).searchParams.get("f-price-buckets");
  assert.equal(await range({ maxPrice: 59.99 }), "PRICE_0_6000", "a product at the limit fits");
  assert.equal(await range({ minPrice: 1.1 }), "PRICE_110_100000000001");
});

test("search_products rejects a store of another country and a price range that is upside down", async () => {
  const errorOf = async (args: object) => ((await callTool("search_products", { query: "desk", ...args })) as ToolCallResult).content[0].text;
  assert.match(await errorOf({ storeId: "522" }), /: storeId: store 522 is in KR: pass that as countryCode\./);
  assert.match(await errorOf({ storeId: "999" }), /: storeId: 999 is not one of the stores that list_stores and find_nearby_stores give\./);
  assert.match(await errorOf({ minPrice: 100, maxPrice: 50 }), /: maxPrice: is less than minPrice\./);
});

// ── get_store_hours ───────────────────────────────────────────────────────────

const weekdayHours = (open: string, close: string) => ["MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => ({ day, open, close }));

/** A store as IKEA lists it, closed on Sundays. */
const listedStore = (id: string, timezone: string, hours: object = {}) => ({
  id,
  name: `IKEA ${id}`,
  address: { city: "City", displayAddress: `1 Street, City ${id}`, timezone },
  hours: { normal: weekdayHours("10:00", "21:00"), exceptions: [], closed: [], restaurant: [], ...hours },
});

const STORE_LISTS: Record<string, unknown> = {
  "us/en": [
    listedStore("399", "America/Los_Angeles", {
      exceptions: [{ date: "2026-12-31", open: "10:00", close: "18:00", reason: "New Year's Eve " }, { date: "2027-01-03", open: "12:00", close: "17:00", reason: "" }],
      closed: [{ date: "2027-01-01", reason: "New Year's Day" }],
    }),
    listedStore("026", "America/Detroit", { normal: [] }),
  ],
  "kr/ko": [listedStore("522", "Asia/Seoul")],
};

/** What `name` answers at a moment, with IKEA's store lists by locale. */
async function askAt(moment: string, name: string, args: object, lists: Record<string, unknown> = STORE_LISTS) {
  const asked: string[] = [];
  const clock = mock.method(Date, "now", () => Date.parse(moment));
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => {
    const locale = /^https:\/\/www\.ikea\.com\/(\w+\/\w+)\/meta-data\/informera\/stores-detailed\.json$/.exec(String(url))![1];
    asked.push(locale);
    return new Response(JSON.stringify(lists[locale]));
  });
  try {
    return { asked, result: (await callTool(name, args)) as ToolCallResult };
  } finally {
    clock.mock.restore();
    fetchMock.mock.restore();
  }
}

test("get_store_hours gives each day from today at the store, with its holidays and special hours", async () => {
  // 31 December in Los Angeles, 1 January in Seoul.
  const { asked, result } = await askAt("2027-01-01T02:30:00Z", "get_store_hours", { storeIds: ["399", "522"], days: 4 });
  assert.deepEqual(asked.sort(), ["kr/ko", "us/en"]);
  const [burbank, goyang] = JSON.parse(result.content[0].text).stores;
  assert.deepEqual(burbank, {
    storeId: "399",
    storeLabel: "399 (Burbank, CA)",
    address: "1 Street, City 399",
    timeZone: "America/Los_Angeles",
    localTime: "2026-12-31 18:30",
    days: [
      { date: "2026-12-31", day: "THU", open: "10:00", close: "18:00", reason: "New Year's Eve" },
      { date: "2027-01-01", day: "FRI", open: null, close: null, reason: "New Year's Day" },
      { date: "2027-01-02", day: "SAT", open: "10:00", close: "21:00" },
      { date: "2027-01-03", day: "SUN", open: "12:00", close: "17:00" },
    ],
  });
  assert.equal(goyang.localTime, "2027-01-01 11:30");
  assert.deepEqual(
    goyang.days.map((d: { date: string; open: string | null }) => [d.date, d.open]),
    [["2027-01-01", "10:00"], ["2027-01-02", "10:00"], ["2027-01-03", null], ["2027-01-04", "10:00"]],
    "a weekday that IKEA leaves out is closed"
  );
});

test("get_store_hours asks once per country, and says when IKEA gives no hours", async () => {
  const { asked, result } = await askAt("2027-01-01T20:00:00Z", "get_store_hours", { storeIds: ["026", "399", "921"] });
  assert.deepEqual(asked, ["us/en"]);
  const [canton, burbank, brooklyn] = JSON.parse(result.content[0].text).stores;
  assert.deepEqual([canton.address, canton.days], ["1 Street, City 026", []]);
  assert.equal(burbank.days.length, 7);
  assert.deepEqual(brooklyn, { storeId: "921", storeLabel: "921 (Brooklyn, NY)", address: null, timeZone: null, localTime: null, days: [] }, "not in IKEA's list");
});

test("get_store_hours rejects a store that is not in the catalog, and names what IKEA changed", async () => {
  const { asked, result } = await askAt("2027-01-01T20:00:00Z", "get_store_hours", { storeIds: ["399", "999"] });
  assert.equal(
    result.content[0].text,
    "Invalid input for get_store_hours: storeIds.1: 999 is not one of the stores that list_stores and find_nearby_stores give. Fix the arguments and call the tool again."
  );
  assert.deepEqual(asked, []);

  const changed = { "us/en": [listedStore("399", "America/Los_Angeles", { normal: undefined })] };
  const { result: odd } = await askAt("2027-01-01T20:00:00Z", "get_store_hours", { storeIds: ["399"] }, changed);
  assert.equal(odd.content[0].text, "get_store_hours failed: IKEA store list response changed: 399.hours.normal is missing. This server needs an update.");
});

test("find_best_store_for_item ranks stores by quantity and cuts at maxResults as before", async () => {
  const qty: Record<string, number> = { "256": 5, "149": 30, "216": 30, "039": 12 };
  const out = await callStockTool(
    "find_best_store_for_item",
    { itemNo: "20522046", storeIds: ["256", "216", "149", "039"], maxResults: 3 },
    (id: string) => withRange(true, qty[id])
  );
  assert.deepEqual(out.stores.map((r: { storeId: string }) => r.storeId), ["149", "216", "039"]);
  assert.deepEqual(out.leftOut, []);
  assert.equal(out.searched, 4);
});

test("find_best_store_for_cart leaves out an unknown store and says so", async () => {
  const out = await callStockTool(
    "find_best_store_for_cart",
    { items: [{ itemNo: "20522046", quantity: 1 }], storeIds: ["256", "999", "026"] },
    (id: string) => ANSWER_BY_STORE[id]
  );
  assert.deepEqual(Object.keys(out), ["stores", "searched", "leftOut"]);
  assert.deepEqual(out.stores.map((r: { storeId: string; allSufficient: boolean }) => [r.storeId, r.allSufficient]), [["256", true], ["026", false]]);
  assert.equal(out.searched, 3);
  assert.deepEqual(out.leftOut, [{ storeId: "999", storeLabel: "999", reason: "unknown_store" }]);
});

// ── A store that IKEA does not answer for ─────────────────────────────────────

const timesOut = () => {
  throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
};
/** Store 256 answers. Each of the others fails in its own way, on the retry too. */
const ONLY_256_ANSWERS: Record<string, () => unknown> = {
  "149": () => new Response("down", { status: 503, statusText: "Service Unavailable" }),
  "256": () => makeStockResponse(),
  "216": timesOut,
  "039": () => {
    throw new TypeError("fetch failed");
  },
  "026": () => new Response("no", { status: 403, statusText: "Forbidden" }),
  "399": () => new Response("<html>Please wait</html>"),
  "921": () => ({ stock: [] }),
};
const STORES_256_AND_FAILING = ["149", "256", "216", "039", "026", "399", "921"];

test("compare_store_stock answers the other stores when IKEA gives no usable answer for some", async () => {
  const rows = await callStockTool("compare_store_stock", { itemNo: "20522046", storeIds: STORES_256_AND_FAILING }, (id: string) => ONLY_256_ANSWERS[id]());
  const meaning = "no usable answer from IKEA for this store; try again";
  const failed = (storeId: string, message: string) => [storeId, null, [{ code: 0, message, meaning }]];
  assert.deepEqual(rows.map((r: { storeId: string; quantity: number | null; errors: object[] }) => [r.storeId, r.quantity, r.errors]), [
    failed("149", "HTTP 503"),
    ["256", 42, []],
    failed("216", "no response"),
    failed("039", "no response"),
    failed("026", "HTTP 403"),
    failed("399", "unreadable answer"),
    failed("921", "unreadable answer"),
  ]);
  for (const row of rows) assert.deepEqual(Object.keys(row), Object.keys(rows[1]), row.storeId);
});

for (const [name, args] of [
  ["find_best_store_for_item", { itemNo: "20522046" }],
  ["find_best_store_for_cart", { items: [{ itemNo: "20522046" }, { itemNo: "40477340" }] }],
] as [string, object][]) {
  test(`${name} ranks the other stores when IKEA gives no usable answer for some`, async () => {
    const storeIds = STORES_256_AND_FAILING;
    const out = await callStockTool(name, { ...args, storeIds }, (id: string) => ONLY_256_ANSWERS[id]());
    assert.deepEqual(out.stores.map((r: { storeId: string }) => r.storeId), ["256"]);
    assert.equal(out.searched, storeIds.length);
    assert.deepEqual(out.leftOut, storeIds.filter((id) => id !== "256").map((storeId) => ({ storeId, storeLabel: storeLabel(storeId), reason: "store_error" })));
  });
}

test("a call fails and says why when IKEA gives no usable answer for any of the stores", async () => {
  const cases: [() => Response, RegExp][] = [
    [timesOut, /^compare_store_stock failed: the IKEA API did not answer in time/],
    [() => new Response("no", { status: 403, statusText: "Forbidden" }), /^compare_store_stock failed: HTTP 403 Forbidden/],
    [() => new Response('{"stock":[]}'), /^compare_store_stock failed: IKEA stock response changed: /],
  ];
  for (const [answer, message] of cases) {
    const fetchMock = mock.method(globalThis, "fetch", async () => answer());
    try {
      const result = (await callTool("compare_store_stock", { itemNo: "20522046", storeIds: ["256", "149"] })) as { isError?: boolean; content: { text: string }[] };
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, message);
    } finally {
      fetchMock.mock.restore();
    }
  }
});

test("a country-wide search fails after the first ten stores when IKEA answers for none of them", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => timesOut());
  try {
    const result = (await callTool("compare_store_stock", { itemNo: "20522046", countryCode: "US" })) as { isError?: boolean };
    assert.equal(result.isError, true);
    await new Promise((r) => setTimeout(r, 20)); // requests started after the answer would show up here
    assert.equal(fetchMock.mock.callCount(), 11, "one for the country, then the first ten stores");
  } finally {
    fetchMock.mock.restore();
  }
});

test("a country-wide search waits for the slowest of the first ten stores before it gives up", async () => {
  const storeIds = storeIdsByCountry("US");
  const slow = storeIds[9];
  const refused = new Set(storeIds.slice(0, 9));
  const rows = await callStockTool("compare_store_stock", { itemNo: "20522046", countryCode: "US" }, async (id: string) => {
    if (id === slow) await new Promise((r) => setTimeout(r, 50));
    return refused.has(id) ? new Response("no", { status: 403 }) : makeStockResponse();
  });
  assert.deepEqual(rows.filter((r: { quantity: number | null }) => r.quantity === null).map((r: { storeId: string }) => r.storeId), [...refused]);
});

test("a country-wide search stops asking IKEA after 30 seconds and answers what it has", async () => {
  let now = 1_000_000;
  const clock = mock.method(Date, "now", () => now);
  const asked: string[] = [];
  try {
    const storeIds = storeIdsByCountry("CA");
    // Ten requests run at a time. The time runs out while the tenth is on its way.
    const out = await callStockTool("find_best_store_for_item", { itemNo: "20522046", countryCode: "CA", maxResults: 50 }, (id: string) => {
      if (asked.push(id) === 10) now += CALL_TIMEOUT_MS;
      return makeStockResponse();
    });
    assert.deepEqual(asked, storeIds.slice(0, 10));
    assert.equal(out.stores.length, 10);
    assert.deepEqual(out.leftOut.map((s: { storeId: string; reason: string }) => [s.storeId, s.reason]), storeIds.slice(10).map((id) => [id, "store_error"]));
  } finally {
    clock.mock.restore();
  }
});

// ── A whole country in one request ────────────────────────────────────────────

/** What IKEA answers for a country, made of what each of its stores answers. The country has a row of its own, about delivery. */
function countryAnswer(countryCode: string, stores: Record<string, { availabilities?: object[] | null; salesLocations?: object[] }>, notInCountry: string[] = []) {
  const country = { classUnitKey: { classUnitCode: countryCode, classUnitType: "RU" } };
  const ofStore = (key: "availabilities" | "salesLocations") =>
    Object.entries(stores).flatMap(([id, answer]) => (answer[key] ?? []).map((row) => ({ ...row, classUnitKey: { classUnitCode: id, classUnitType: "STO" } })));
  return {
    availabilities: [{ ...country, availableForHomeDelivery: true, buyingOption: { homeDelivery: { range: { inRange: true } } }, itemKey: { itemNo: "20522046", itemType: "ART" } }, ...ofStore("availabilities")],
    salesLocations: ofStore("salesLocations"),
    ...(notInCountry.length ? { errors: notInCountry.map((itemNo) => ({ code: 404, details: { ...country.classUnitKey, itemNo }, message: "Not found" })) } : {}),
    timestamp: "t",
  };
}

const refuseStore = (id: string) => assert.fail(`store ${id} was asked by itself`);

test("a country-wide search asks IKEA once, and answers what the stores answer one by one", async () => {
  const korea = storeIdsByCountry("KR");
  const notFound = (storeId: string) => ({ code: 404, details: { classUnitCode: storeId, classUnitType: "STO", itemNo: "40477340" }, message: "Not found" });
  const place = salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION]);
  const stores: Record<string, { availabilities: object[]; salesLocations?: object[] }> = Object.fromEntries(
    korea.map((id, i) => [id, { availabilities: [withRestocks("20522046", i * 10, [RESTOCK_TOMORROW])], ...(i % 2 ? { salesLocations: [place] } : {}) }])
  );
  stores["1358"] = { availabilities: withRange(false).availabilities! };
  const country = countryAnswer("KR", stores, ["40477340"]);
  const items = [{ itemNo: "20522046", quantity: 15 }, { itemNo: "40477340" }];
  for (const [name, what, answer] of [
    ["compare_store_stock", { itemNo: "20522046" }, { ...country, errors: undefined }],
    ["compare_store_stock", { itemNo: "40477340" }, { ...country, availabilities: [], salesLocations: [] }],
    ["find_best_store_for_item", { itemNo: "20522046", minQuantity: 20 }, country],
    ["find_best_store_for_cart", { items }, country],
  ] as const) {
    const asksFor = (itemNo: string) => JSON.stringify(what).includes(itemNo);
    const ask = (id: string) => ({ ...(asksFor("20522046") ? stores[id] : { availabilities: [] }), ...(asksFor("40477340") ? { errors: [notFound(id)] } : {}), timestamp: "t" });
    assert.deepEqual(await callStockTool(name, { ...what, countryCode: "KR" }, refuseStore, answer), await callStockTool(name, { ...what, storeIds: korea }, ask), name);
  }
});

test("a store that the country's answer leaves out, or says something odd about, is asked itself", async () => {
  const korea = storeIdsByCountry("KR");
  const stores: Record<string, { availabilities: object[] }> = Object.fromEntries(korea.map((id) => [id, { availabilities: [makeAvailability("20522046", 7)] }]));
  delete stores["373"];
  stores["522"] = { availabilities: [{ ...makeAvailability("20522046", 7), buyingOption: {} }] };
  const asked: string[] = [];
  const rows = await callStockTool("compare_store_stock", { itemNo: "20522046", countryCode: "KR" }, (id: string) => {
    asked.push(id);
    return id === "373" ? makeStockResponse() : new Response("no", { status: 403 });
  }, countryAnswer("KR", stores));
  assert.deepEqual(asked, ["373", "522"]);
  assert.deepEqual(rows.map((r: { quantity: number | null }) => r.quantity), [42, null, 7, 7, 7, 7]);
  assert.equal(rows[1].errors[0].message, "HTTP 403");
});

test("a country-wide search does not ask store by store when IKEA asks for fewer requests", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response("slow down", { status: 429, statusText: "Too Many Requests", headers: { "Retry-After": "0.01" } }));
  try {
    const result = (await callTool("compare_store_stock", { itemNo: "20522046", countryCode: "US" })) as ToolCallResult;
    assert.match(result.content[0].text, /^compare_store_stock failed: HTTP 429 Too Many Requests/);
    assert.equal(fetchMock.mock.callCount(), 2, "the request and its one retry");
  } finally {
    fetchMock.mock.restore();
  }
});

test("with near, a left-out store carries its distance", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(ANSWER_BY_STORE["026"])));
  try {
    const out = await answerOf("find_best_store_for_item", { itemNo: "20522046", near: { latitude: TORONTO.lat, longitude: TORONTO.lon }, nearestStores: 2 });
    assert.deepEqual(out.stores, []);
    assert.equal(out.searched, 2);
    assert.deepEqual(out.leftOut.map((s: { reason: string }) => s.reason), ["not_stocked", "not_stocked"]);
    assert.ok(out.leftOut.every((s: { distanceKm?: number }) => typeof s.distanceKm === "number"));
    assert.ok(out.leftOut[0].distanceKm <= out.leftOut[1].distanceKm, "in the order searched, nearest first");
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_item with near searches only the closest stores and reports their distance", async () => {
  const asked: string[] = [];
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => {
    asked.push(String(url).match(/\/sto\/(\d+)/)?.[1] ?? "?");
    return new Response(JSON.stringify(makeStockResponse()));
  });
  try {
    const out = await answerOf("find_best_store_for_item", { itemNo: "20522046", near: { latitude: TORONTO.lat, longitude: TORONTO.lon }, nearestStores: 3 });
    const rows = out.stores;
    assert.equal(out.searched, 3);
    assert.deepEqual(out.leftOut, []);
    assert.equal(asked.length, 3, "only the three closest stores were queried");
    assert.ok(asked.every((id) => storeCountry(id) === "CA"));
    assert.equal(rows.length, 3);
    assert.ok(rows.every((r: { distanceKm?: number }) => typeof r.distanceKm === "number"));
    assert.ok(rows[0].distanceKm <= rows[1].distanceKm && rows[1].distanceKm <= rows[2].distanceKm, "nearest first");
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_item without near keeps its row keys", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const rows = (await answerOf("find_best_store_for_item", { itemNo: "20522046", storeIds: ["399", "026"] })).stores;
    assert.deepEqual(Object.keys(rows[0]), ["storeId", "storeLabel", "availableForCashCarry", "quantity", "messageType"]);
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_cart with near ranks equally good stores nearest first", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const { stores: rows } = await answerOf("find_best_store_for_cart", {
      items: [{ itemNo: "20522046", quantity: 1 }],
      near: { latitude: TORONTO.lat, longitude: TORONTO.lon },
      nearestStores: 4,
      maxResults: 4,
    });
    assert.equal(rows.length, 4);
    const km = rows.map((r: { distanceKm: number }) => r.distanceKm);
    assert.deepEqual(km, [...km].sort((a, b) => a - b));
  } finally {
    fetchMock.mock.restore();
  }
});

const NEAR_TORONTO = { latitude: 43.65, longitude: -79.38 };

test("resolveTargets with near and maxDistanceKm keeps only the stores within that distance, nearest first", () => {
  const { storeIds, distances } = resolveTargets({ near: NEAR_TORONTO, nearestStores: 5, maxDistanceKm: 15 });
  assert.ok(storeIds.includes("256"));
  assert.ok(storeIds.includes("149"));
  assert.equal(distances.size, storeIds.length);
  const km = storeIds.map((id) => distances.get(id) as number);
  assert.ok(km.every((d) => d <= 15));
  assert.deepEqual(km, [...km].sort((a, b) => a - b));
});

test("resolveTargets ignores maxDistanceKm when storeIds are given", () => {
  const { storeIds, distances } = resolveTargets({ storeIds: ["399", "026"], maxDistanceKm: 1, nearestStores: 5 });
  assert.deepEqual(storeIds, ["399", "026"]);
  assert.equal(distances.size, 0);
});

test("ranking schemas accept maxDistanceKm with near or with storeIds", () => {
  assert.equal(FindBestStoreInput.parse({ itemNo: "20522046", near: NEAR_TORONTO, maxDistanceKm: 50 }).maxDistanceKm, 50);
  assert.equal(
    FindBestStoreForCartInput.parse({ items: [{ itemNo: "20522046" }], near: NEAR_TORONTO, maxDistanceKm: 50 }).maxDistanceKm,
    50
  );
  assert.equal(FindBestStoreInput.parse({ itemNo: "20522046", storeIds: ["399", "026"], maxDistanceKm: 1 }).maxDistanceKm, 1);
  assert.equal(FindBestStoreInput.parse({ itemNo: "20522046", near: NEAR_TORONTO }).maxDistanceKm, undefined);
});

test("ranking schemas reject maxDistanceKm without near or storeIds", () => {
  assert.throws(() => FindBestStoreInput.parse({ itemNo: "20522046", maxDistanceKm: 50 }), /maxDistanceKm needs near/);
  assert.throws(
    () => FindBestStoreForCartInput.parse({ items: [{ itemNo: "20522046" }], maxDistanceKm: 50 }),
    /maxDistanceKm needs near/
  );
  assert.throws(
    () => FindBestStoreInput.parse({ itemNo: "20522046", countryCode: "CA", maxDistanceKm: 50 }),
    /maxDistanceKm needs near/
  );
});

test("ranking schemas reject a zero or negative maxDistanceKm like FindNearbyStoresInput", () => {
  for (const maxDistanceKm of [0, -5]) {
    assert.throws(() => FindBestStoreInput.parse({ itemNo: "20522046", near: NEAR_TORONTO, maxDistanceKm }));
    assert.throws(() => FindBestStoreForCartInput.parse({ items: [{ itemNo: "20522046" }], near: NEAR_TORONTO, maxDistanceKm }));
    assert.throws(() => FindNearbyStoresInput.parse({ latitude: 43.65, longitude: -79.38, maxDistanceKm }));
  }
});

test("find_best_store_for_item returns an empty list without calling IKEA when no store is within maxDistanceKm", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const answer = await answerOf("find_best_store_for_item", { itemNo: "20522046", near: NEAR_TORONTO, maxDistanceKm: 0.1 });
    assert.deepEqual(answer, { stores: [], searched: 0, leftOut: [] });
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_cart returns an empty list without calling IKEA when no store is within maxDistanceKm", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const answer = await answerOf("find_best_store_for_cart", { items: [{ itemNo: "20522046", quantity: 1 }], near: NEAR_TORONTO, maxDistanceKm: 0.1 });
    assert.deepEqual(answer, { stores: [], searched: 0, leftOut: [] });
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("callTool reports maxDistanceKm without near as a tool error that names the field", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const result = (await callTool("find_best_store_for_item", { itemNo: "20522046", maxDistanceKm: 50 })) as {
      isError?: boolean;
      content: { text: string }[];
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /^Invalid input for find_best_store_for_item: maxDistanceKm: maxDistanceKm needs near/);
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("tool schemas — the ranking tools list maxDistanceKm with a description", () => {
  for (const tool of [findBestStoreForItemTool, findBestStoreForCartTool]) {
    const props = tool.inputSchema.properties as unknown as Record<string, { type?: string; description?: string }>;
    assert.equal(props.maxDistanceKm.type, "number", `${tool.name} maxDistanceKm type`);
    assert.equal(props.maxDistanceKm.description, "Leave out stores farther than this.", `${tool.name} maxDistanceKm description`);
  }
});

test("docs — docs/demo.svg is the render of docs/demo/session.json", () => {
  const script = fileURLToPath(new URL("../scripts/render-demo.mjs", import.meta.url));
  try {
    execFileSync(process.execPath, [script, "--check"], { stdio: "pipe" });
  } catch (error) {
    const { status, stdout } = error as { status: number; stdout: Buffer };
    assert.fail(`render-demo.mjs --check exited ${status}: ${stdout}`);
  }
});

const BILLY_FOR_MEMBERS = searchBodyWithProduct({ ...makeSearchProduct(), salesPrice: FAMILY_PRICE_KR, gprDescription: { numberOfVariants: 2, variants: makeSearchVariants() } });

// The tool whose README section holds each tool's Output example, and a call that reaches the IKEA mock.
// compare_store_stock has no example of its own: its README says the rows have the check_store_stock shape.
const OUTPUT_EXAMPLE_CALLS: { tool: string; example: string; args: object; body: unknown }[] = [
  { tool: "search_products", example: "search_products", args: { query: "BILLY" }, body: BILLY_FOR_MEMBERS },
  { tool: "get_product_details", example: "get_product_details", args: { itemNo: "20522046" }, body: BILLY_FOR_MEMBERS },
  { tool: "list_stores", example: "list_stores", args: { countryCode: "NO" }, body: {} },
  { tool: "find_nearby_stores", example: "find_nearby_stores", args: { latitude: 43.65, longitude: -79.38 }, body: {} },
  ...[
    { tool: "check_store_stock", example: "check_store_stock", args: { itemNo: "20522046", storeId: "256" } },
    { tool: "compare_store_stock", example: "check_store_stock", args: { itemNo: "20522046", storeIds: ["256", "149"] } },
    { tool: "check_multi_item_stock", example: "check_multi_item_stock", args: { storeId: "256", itemNos: ["20522046"] } },
    { tool: "check_cart_availability", example: "check_cart_availability", args: { storeId: "256", items: [{ itemNo: "20522046" }] } },
  ].map((call) => ({ ...call, body: { ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])] } })),
  { tool: "get_store_hours", example: "get_store_hours", args: { storeIds: ["399"] }, body: [listedStore("399", "UTC", { closed: [{ date: new Date().toISOString().slice(0, 10), reason: "Holiday" }] })] },
  { tool: "check_delivery", example: "check_delivery", args: { itemNos: ["20522046"], countryCode: "US" }, body: {} },
  // The ranking tools rank store 256 and leave out the made-up store 999, so the check reaches into stores[0] and leftOut[0].
  ...[
    { tool: "find_best_store_for_item", example: "find_best_store_for_item", args: { itemNo: "20522046", storeIds: ["256", "999"] } },
    { tool: "find_best_store_for_cart", example: "find_best_store_for_cart", args: { items: [{ itemNo: "20522046" }], storeIds: ["256", "999"] } },
  ].map((call) => ({ ...call, body: (id: string) => ANSWER_BY_STORE[id] })),
];

function readmeOutputExample(readme: string, tool: string): unknown {
  const start = readme.indexOf(`### \`${tool}\``);
  assert.ok(start !== -1, `README has no section for ${tool}`);
  const next = readme.slice(start + 1).search(/\n##+ /);
  const section = readme.slice(start, next === -1 ? undefined : start + 1 + next);
  const output = section.indexOf("**Output**");
  assert.ok(output !== -1, `README section of ${tool} has no **Output**`);
  const block = /```json\r?\n([\s\S]*?)\r?\n```/.exec(section.slice(output));
  assert.ok(block, `README section of ${tool} has no JSON block under **Output**`);
  return JSON.parse(block[1]);
}

// Lists the keys that one side has and the other lacks. Values are ignored; an empty array on either side matches any array.
function keyDifferences(documented: unknown, returned: unknown, path: string): string[] {
  if (Array.isArray(documented) !== Array.isArray(returned)) {
    return [`${path} is ${Array.isArray(returned) ? "" : "not "}a list, but the README shows ${Array.isArray(documented) ? "" : "no "}list`];
  }
  if (Array.isArray(documented) && Array.isArray(returned)) {
    return documented.length > 0 && returned.length > 0 ? keyDifferences(documented[0], returned[0], `${path}[0]`) : [];
  }
  const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObject(documented) || !isObject(returned)) return [];
  return [
    ...Object.keys(returned).filter((k) => !(k in documented)).map((k) => `${path}.${k} is returned but missing from the README`),
    ...Object.keys(documented).filter((k) => !(k in returned)).map((k) => `${path}.${k} is in the README but not returned`),
    ...Object.keys(documented).filter((k) => k in returned).flatMap((k) => keyDifferences(documented[k], returned[k], `${path}.${k}`)),
  ];
}

test("docs — each README Output example has the keys its tool returns", async () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const differences: string[] = [];
  for (const { tool, example, args, body } of OUTPUT_EXAMPLE_CALLS) {
    const output = await callStockTool(tool, args, body, { availabilities: [deliveryRow("20522046", true, true)] });
    // compare_store_stock returns rows, and the check_store_stock example shows one row.
    const returned = example === tool ? output : output[0];
    if (tool.startsWith("find_best_store_for_")) {
      assert.ok(returned.stores.length > 0 && returned.leftOut.length > 0, `${tool} mock ranks one store and leaves one out`);
    }
    try {
      differences.push(...keyDifferences(readmeOutputExample(readme, example), returned, tool));
    } catch (error) {
      differences.push(`${tool}: ${(error as Error).message}`);
    }
  }
  assert.deepEqual(differences, []);
});

// ── Protocol eras ─────────────────────────────────────────────────────────────

/** Sends one request to the HTTP handler. A 2026-07-28 client names its protocol version in every request. */
function postOverHttp(method: string, params: object, protocolVersion?: "2026-07-28", signal?: AbortSignal): Promise<Response> {
  const name = "name" in params ? String(params.name) : undefined;
  const _meta = protocolVersion && {
    "io.modelcontextprotocol/protocolVersion": protocolVersion,
    "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  return createMcpHandler(createServer).fetch(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(protocolVersion && { "MCP-Protocol-Version": protocolVersion, "Mcp-Method": method }),
        ...(protocolVersion && name && { "Mcp-Name": name }),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: _meta ? { ...params, _meta } : params }),
      signal,
    })
  );
}

/** Gives the JSON-RPC answer to one request. */
async function rpcOverHttp(method: string, params: object, protocolVersion?: "2026-07-28") {
  const res = await postOverHttp(method, params, protocolVersion);
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return JSON.parse(text.match(/^data: (.*)$/m)?.[1] ?? text);
}

async function askOverHttp(...request: Parameters<typeof rpcOverHttp>) {
  const { result, error } = await rpcOverHttp(...request);
  assert.equal(error, undefined);
  return result;
}

test("a client of a 2025 protocol version and a 2026-07-28 client get the same tools and answers", async () => {
  const expectedTools = JSON.parse(JSON.stringify(listTools())) as ReturnType<typeof listTools>;
  const isList = (tool: { outputSchema?: { type?: unknown } }) => tool.outputSchema?.type === "array";
  const call = { name: "list_stores", arguments: { countryCode: "KR" } };
  const { content, structuredContent } = await callTool(call.name, call.arguments);
  for (const version of [undefined, "2026-07-28"] as const) {
    const { tools } = await askOverHttp("tools/list", {}, version);
    assert.deepEqual(
      tools.filter((_: unknown, i: number) => version || !isList(expectedTools[i])),
      expectedTools.filter((tool) => version || !isList(tool))
    );
    const answer = await askOverHttp("tools/call", call, version);
    assert.deepEqual([answer.content, answer.structuredContent], [content, structuredContent]);
  }
});

test("an answer that is a list is { result: [...] } in structuredContent for a client of a 2025 protocol version, which takes only an object", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    for (const call of [
      { name: "check_multi_item_stock", arguments: { itemNos: ["20522046"], storeId: "256" } },
      { name: "compare_store_stock", arguments: { itemNo: "20522046", storeIds: ["256", "149"] } },
    ]) {
      const rows = await answerOf(call.name, call.arguments);
      assert.ok(Array.isArray(rows), call.name);
      for (const [version, structured, root] of [[undefined, { result: rows }, "object"], ["2026-07-28", rows, "array"]] as const) {
        const answer = await askOverHttp("tools/call", call, version);
        assert.deepEqual([JSON.parse(answer.content[0].text), answer.structuredContent], [rows, structured]);
        const { tools } = await askOverHttp("tools/list", {}, version);
        assert.equal(tools.find((tool: { name: string }) => tool.name === call.name).outputSchema.type, root);
      }
    }
  } finally {
    fetchMock.mock.restore();
  }
});

test("an unknown tool name is a protocol error with the code for invalid parameters", async () => {
  for (const version of [undefined, "2026-07-28"] as const) {
    const { error } = await rpcOverHttp("tools/call", { name: "no_such_tool", arguments: {} }, version);
    assert.deepEqual(error, { code: -32602, message: "Unknown tool: no_such_tool" });
  }
});

test("a 2026-07-28 client may keep the list of tools and the server's description for an hour", async () => {
  for (const method of ["tools/list", "server/discover"]) {
    const { ttlMs, cacheScope } = await askOverHttp(method, {}, "2026-07-28");
    assert.deepEqual({ ttlMs, cacheScope }, { ttlMs: 3_600_000, cacheScope: "public" }, method);
  }
});

test("a call that its client has cancelled asks IKEA about no more stores", async () => {
  const client = new AbortController();
  const fetchMock = mock.method(globalThis, "fetch", async () => {
    client.abort();
    return new Response(JSON.stringify(makeStockResponse()));
  });
  try {
    const call = { name: "compare_store_stock", arguments: { itemNo: "20522046", countryCode: "US" } };
    await postOverHttp("tools/call", call, "2026-07-28", client.signal);
    await new Promise((resolve) => setTimeout(resolve, 100)); // enough to ask about every store
    assert.equal(fetchMock.mock.callCount(), 1);
  } finally {
    fetchMock.mock.restore();
  }
});

test("the server tells the model which tools to use, and names only tools and countries that exist", async () => {
  const { instructions } = await askOverHttp("server/discover", {}, "2026-07-28");
  const client = { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } };
  assert.equal((await askOverHttp("initialize", client)).instructions, instructions);
  const tools = listTools().map((tool) => tool.name);
  for (const name of instructions.match(/[a-z]+(_[a-z]+)+/g)) assert.ok(tools.includes(name), name);
  assert.deepEqual(instructions.match(/\b[A-Z]{2}\b/g), [...COUNTRY_CODES]);
});

test("server.json, the entry in the MCP registry, has the name and version of the package", () => {
  const readJson = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
  const { name, version, mcpName } = readJson("package.json");
  const entry = readJson("server.json");
  assert.deepEqual([entry.name, entry.version], [mcpName, version]);
  assert.deepEqual(entry.packages.map((p: { identifier: string; version: string }) => [p.identifier, p.version]), [[name, version]]);
});
