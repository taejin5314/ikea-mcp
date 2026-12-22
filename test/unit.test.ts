import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { checkSearchResponse, checkStockResponse, projectStock, projectProduct, projectMultiItemStock, type StockResponse } from "../src/services/ikea.js";
import { storeIdsByCountry, STORE_LABELS, STORES, storeLabel, storeLabelFor, storeCountry, allStoreIds } from "../src/data/stores.js";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { COUNTRY_CODES, DEFAULT_LANG_CODE, defaultLangCode, isCountryCode } from "../src/data/countries.js";
import { listStoresTool } from "../src/tools/list_stores.js";
import { compareStoreStockTool } from "../src/tools/compare_store_stock.js";
import { findBestStoreForItemTool } from "../src/tools/find_best_store_for_item.js";
import { findBestStoreForCartTool } from "../src/tools/find_best_store_for_cart.js";
import { searchProductsTool } from "../src/tools/search_products.js";
import { getProductDetailsTool } from "../src/tools/get_product_details.js";
import { checkCartAvailabilityTool } from "../src/tools/check_cart_availability.js";
import { callTool, listTools } from "../src/server.js";
import { toToolError, UpstreamShapeError } from "../src/utils/errors.js";
import { fetchJson, REQUEST_TIMEOUT_MS } from "../src/utils/http.js";
import { ZodError } from "zod";
import { distanceKm, nearestStores } from "../src/data/geo.js";
import { catalogRecord, recordLine } from "../scripts/feeds.mjs";
import { STORE_COORDINATES } from "../src/data/store-coordinates.js";
import { findNearbyStoresTool } from "../src/tools/find_nearby_stores.js";
import { resolveTargets } from "../src/tools/targets.js";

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

test("projectStock — null availabilities (405 store-not-found) returns null fields", () => {
  const result = projectStock(makeStockResponse({
    availabilities: null,
    errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }],
  }));
  assert.equal(result.availableForCashCarry, false);
  assert.equal(result.quantity, null);
  assert.equal(result.messageType, null);
  assert.equal(result.errors![0].meaning, "store ID does not exist");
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

test("projectStock — 405 error annotated as 'store ID does not exist'", () => {
  const result = projectStock(
    makeStockResponse({
      availabilities: [],
      errors: [{ code: 405, message: "Method Not Allowed" }],
    })
  );
  assert.equal(result.errors![0].meaning, "store ID does not exist");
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

// ── find_best_store_for_item ranking logic ────────────────────────────────────

function rankStores(
  entries: { storeId: string; availableForCashCarry: boolean; quantity: number | null }[],
  maxResults: number
) {
  return entries
    .filter((r) => r.availableForCashCarry && r.quantity !== null)
    .sort((a, b) => {
      const diff = (b.quantity ?? 0) - (a.quantity ?? 0);
      return diff !== 0 ? diff : a.storeId.localeCompare(b.storeId);
    })
    .slice(0, maxResults);
}

test("findBestStore — excludes unavailable and null-qty stores", () => {
  const input = [
    { storeId: "399", availableForCashCarry: true, quantity: 50 },
    { storeId: "026", availableForCashCarry: false, quantity: 100 }, // not available
    { storeId: "921", availableForCashCarry: true, quantity: null }, // null qty
  ];
  const result = rankStores(input, 3);
  assert.equal(result.length, 1);
  assert.equal(result[0].storeId, "399");
});

test("findBestStore — sorts descending by quantity", () => {
  const input = [
    { storeId: "399", availableForCashCarry: true, quantity: 20 },
    { storeId: "026", availableForCashCarry: true, quantity: 80 },
    { storeId: "921", availableForCashCarry: true, quantity: 50 },
  ];
  const result = rankStores(input, 3);
  assert.deepEqual(result.map((r) => r.storeId), ["026", "921", "399"]);
});

test("findBestStore — tie-breaks by storeId lexicographic", () => {
  const input = [
    { storeId: "399", availableForCashCarry: true, quantity: 42 },
    { storeId: "026", availableForCashCarry: true, quantity: 42 },
    { storeId: "921", availableForCashCarry: true, quantity: 42 },
  ];
  const result = rankStores(input, 3);
  assert.deepEqual(result.map((r) => r.storeId), ["026", "399", "921"]);
});

test("findBestStore — respects maxResults", () => {
  const input = [
    { storeId: "399", availableForCashCarry: true, quantity: 10 },
    { storeId: "026", availableForCashCarry: true, quantity: 20 },
    { storeId: "921", availableForCashCarry: true, quantity: 30 },
    { storeId: "042", availableForCashCarry: true, quantity: 40 },
  ];
  const result = rankStores(input, 2);
  assert.equal(result.length, 2);
  assert.equal(result[0].storeId, "042");
  assert.equal(result[1].storeId, "921");
});

test("findBestStore — returns empty array when no store has stock", () => {
  const input = [
    { storeId: "999", availableForCashCarry: false, quantity: null },
  ];
  const result = rankStores(input, 3);
  assert.deepEqual(result, []);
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

  assert.equal("id" in out, false);
  assert.equal("imageUrl" in out, true);
  assert.equal("onlineSellable" in out, false);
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

test("projectMultiItemStock — multiple valid items returns correct shape", () => {
  const result = projectMultiItemStock(
    { availabilities: [makeAvailability("20522046", 10), makeAvailability("40477340", 5)], timestamp: "t" },
    ["20522046", "40477340"]
  );
  assert.equal(result.length, 2);
  assert.equal(result[0].itemNo, "20522046");
  assert.equal(result[0].quantity, 10);
  assert.deepEqual(result[0].errors, []);
  assert.equal(result[1].itemNo, "40477340");
  assert.equal(result[1].quantity, 5);
});

test("projectMultiItemStock — preserves input order", () => {
  const result = projectMultiItemStock(
    { availabilities: [makeAvailability("40477340", 5), makeAvailability("20522046", 10)], timestamp: "t" },
    ["20522046", "40477340"]
  );
  assert.equal(result[0].itemNo, "20522046");
  assert.equal(result[1].itemNo, "40477340");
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

/** `body` is IKEA's answer, or a function from the store id in the request URL to that store's answer. */
async function callStockTool(name: string, args: object, body: unknown) {
  const answer = (url: unknown) => (typeof body === "function" ? body(String(url).match(/\/sto\/(\d+)/)?.[1]) : body);
  const fetchMock = mock.method(globalThis, "fetch", async (url: unknown) => new Response(JSON.stringify(answer(url))));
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

import { CompareStoreStockInput, CheckCartAvailabilityInput, FindBestStoreForCartInput, FindNearbyStoresInput, ListStoresInput, CheckMultiItemStockInput, FindBestStoreInput, SearchProductsInput, GetProductDetailsInput } from "../src/schemas/index.js";

test("compareStoreStock — storeIds provided, no countryCode: uses storeIds", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "20522046", storeIds: ["399", "026"] });
  assert.deepEqual(input.storeIds, ["399", "026"]);
  assert.equal(input.countryCode, undefined);
});

test("compareStoreStock — countryCode US, no storeIds: parses and storeIds undefined", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "20522046", countryCode: "US" });
  assert.equal(input.storeIds, undefined);
  assert.equal(input.countryCode, "US");
  const ids = storeIdsByCountry("US");
  assert.ok(ids.length > 0);
  assert.ok(ids.includes("399"));
});

test("compareStoreStock — countryCode CA, no storeIds: parses and storeIds undefined", () => {
  const input = CompareStoreStockInput.parse({ itemNo: "20522046", countryCode: "CA" });
  assert.equal(input.storeIds, undefined);
  assert.equal(input.countryCode, "CA");
  const ids = storeIdsByCountry("CA");
  assert.ok(ids.length > 0);
  assert.ok(ids.includes("149"));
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

test("storeIdsByCountry — CA returns only CA stores", () => {
  const ids = storeIdsByCountry("CA");
  assert.equal(ids.length, 16);
  ids.forEach((id) => assert.equal(storeCountry(id), "CA"));
});

test("storeIdsByCountry — US returns only US stores", () => {
  const ids = storeIdsByCountry("US");
  assert.equal(ids.length, 61);
  ids.forEach((id) => assert.equal(storeCountry(id), "US"));
});

test("storeIdsByCountry — NO returns exactly the eight Norwegian stores", () => {
  assert.deepEqual(storeIdsByCountry("NO"), ["007", "091", "095", "126", "371", "390", "441", "1352"]);
});

test("storeIdsByCountry — KR returns the six Korean stores in store-ID order", () => {
  assert.deepEqual(storeIdsByCountry("KR"), ["373", "522", "582", "602", "726", "1358"]);
});

test("storeIdsByCountry — GB, IE and AU return their stores in store-ID order", () => {
  assert.deepEqual(storeIdsByCountry("GB"), [
    "113", "125", "140", "141", "142", "143", "144", "185", "186", "261", "262", "263", "264",
    "265", "266", "267", "461", "519", "548", "567", "642", "702", "1010", "1201", "1202", "1203",
  ]);
  assert.deepEqual(storeIdsByCountry("IE"), ["038", "1168"]);
  assert.deepEqual(storeIdsByCountry("AU"), ["006", "377", "384", "385", "446", "451", "460", "556", "557", "919"]);
});

test("storeIdsByCountry — the ten countries added from IKEA's lists on 2026-12-03 have their stores and labels", () => {
  const added = { DE: 55, FR: 38, IT: 25, SE: 22, ES: 22, NL: 13, PL: 13, DK: 6, FI: 6, JP: 12 } as const;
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

test("storeIdsByCountry — the countries partition all stores exactly", () => {
  const byCountry = COUNTRY_CODES.map((cc) => storeIdsByCountry(cc));
  const all = allStoreIds();
  assert.ok(byCountry.every((ids) => ids.length > 0), "every country has stores");
  assert.equal(byCountry.flat().length, all.length);
  assert.equal(new Set(byCountry.flat()).size, all.length);
  assert.equal(Object.keys(STORE_LABELS).length, all.length);
});

test("storeIdsByCountry — known CA store 149 is in CA set", () => {
  const ca = storeIdsByCountry("CA");
  assert.ok(ca.includes("149"));
});

test("storeIdsByCountry — known US store 399 is in US set", () => {
  const us = storeIdsByCountry("US");
  assert.ok(us.includes("399"));
});

test("projectMultiItemStock — errors always array, never null", () => {
  const result = projectMultiItemStock(
    { availabilities: [makeAvailability("20522046", 1)], timestamp: "t" },
    ["20522046"]
  );
  assert.ok(Array.isArray(result[0].errors));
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

// ── check_cart_availability projection logic ──────────────────────────────────

function projectCart(
  availabilities: NonNullable<Parameters<typeof projectMultiItemStock>[0]["availabilities"]>,
  errors: { code: number; message: string; details?: { itemNo?: string } }[] | undefined,
  items: { itemNo: string; quantity: number }[]
) {
  const byItemNo = new Map(availabilities.map((a) => [a.itemKey.itemNo, a]));
  const storeError = (errors ?? []).find((e) => e.code === 405);
  return items.map((item) => {
    if (storeError) return { itemNo: item.itemNo, inStock: null, sufficient: false };
    const a = byItemNo.get(item.itemNo);
    if (a) {
      const inStock = a.buyingOption.cashCarry.availability!.quantity; // makeAvailability always sets it
      return { itemNo: item.itemNo, inStock, sufficient: inStock >= item.quantity };
    }
    return { itemNo: item.itemNo, inStock: null, sufficient: false };
  });
}

test("checkCartAvailability — allSufficient true when all items have enough stock", () => {
  const avail = [makeAvailability("20522046", 10), makeAvailability("40477340", 5)];
  const rows = projectCart(avail, undefined, [
    { itemNo: "20522046", quantity: 3 },
    { itemNo: "40477340", quantity: 5 },
  ]);
  assert.ok(rows.every((r) => r.sufficient));
});

test("checkCartAvailability — allSufficient false when one item is short", () => {
  const avail = [makeAvailability("20522046", 2)];
  const rows = projectCart(avail, undefined, [{ itemNo: "20522046", quantity: 3 }]);
  assert.equal(rows[0].sufficient, false);
});

test("checkCartAvailability — 405 store error marks all items insufficient", () => {
  const rows = projectCart([], [{ code: 405, message: "Store not found" }], [
    { itemNo: "20522046", quantity: 1 },
    { itemNo: "40477340", quantity: 1 },
  ]);
  assert.ok(rows.every((r) => !r.sufficient && r.inStock === null));
});

// ── find_best_store_for_cart scoring logic ────────────────────────────────────

interface CartStoreEntry {
  storeId: string;
  items: { itemNo: string; quantity: number; inStock: number | null; sufficient: boolean }[];
}

function scoreCartStores(entries: CartStoreEntry[], maxResults: number) {
  return entries
    .map((e) => {
      const fulfilledCount = e.items.filter((i) => i.sufficient).length;
      const totalStock = e.items.reduce((sum, i) => sum + (i.inStock ?? 0), 0);
      return { ...e, fulfilledCount, totalStock, totalCount: e.items.length, allSufficient: fulfilledCount === e.items.length };
    })
    .sort((a, b) => {
      const fc = b.fulfilledCount - a.fulfilledCount;
      if (fc !== 0) return fc;
      const ts = b.totalStock - a.totalStock;
      if (ts !== 0) return ts;
      return a.storeId.localeCompare(b.storeId);
    })
    .slice(0, maxResults);
}

test("findBestStoreForCart — ranks by fulfilledCount first", () => {
  const entries: CartStoreEntry[] = [
    { storeId: "399", items: [{ itemNo: "A", quantity: 1, inStock: 50, sufficient: true }, { itemNo: "B", quantity: 1, inStock: null, sufficient: false }] },
    { storeId: "026", items: [{ itemNo: "A", quantity: 1, inStock: 10, sufficient: true }, { itemNo: "B", quantity: 1, inStock: 5, sufficient: true }] },
  ];
  const result = scoreCartStores(entries, 3);
  assert.equal(result[0].storeId, "026"); // 2/2 fulfilled
  assert.equal(result[1].storeId, "399"); // 1/2 fulfilled
});

test("findBestStoreForCart — tie-breaks by totalStock", () => {
  const entries: CartStoreEntry[] = [
    { storeId: "399", items: [{ itemNo: "A", quantity: 1, inStock: 10, sufficient: true }] },
    { storeId: "026", items: [{ itemNo: "A", quantity: 1, inStock: 50, sufficient: true }] },
  ];
  const result = scoreCartStores(entries, 3);
  assert.equal(result[0].storeId, "026"); // higher total stock
});

test("findBestStoreForCart — tie-breaks by storeId when fulfilledCount and totalStock equal", () => {
  const entries: CartStoreEntry[] = [
    { storeId: "399", items: [{ itemNo: "A", quantity: 1, inStock: 10, sufficient: true }] },
    { storeId: "026", items: [{ itemNo: "A", quantity: 1, inStock: 10, sufficient: true }] },
  ];
  const result = scoreCartStores(entries, 3);
  assert.equal(result[0].storeId, "026");
  assert.equal(result[1].storeId, "399");
});

test("findBestStoreForCart — respects maxResults", () => {
  const entries: CartStoreEntry[] = [
    { storeId: "399", items: [{ itemNo: "A", quantity: 1, inStock: 30, sufficient: true }] },
    { storeId: "026", items: [{ itemNo: "A", quantity: 1, inStock: 20, sufficient: true }] },
    { storeId: "921", items: [{ itemNo: "A", quantity: 1, inStock: 10, sufficient: true }] },
  ];
  const result = scoreCartStores(entries, 2);
  assert.equal(result.length, 2);
});

test("findBestStoreForCart — allSufficient flag correct", () => {
  const entries: CartStoreEntry[] = [
    { storeId: "399", items: [{ itemNo: "A", quantity: 2, inStock: 10, sufficient: true }, { itemNo: "B", quantity: 3, inStock: 5, sufficient: true }] },
    { storeId: "026", items: [{ itemNo: "A", quantity: 2, inStock: 10, sufficient: true }, { itemNo: "B", quantity: 3, inStock: 1, sufficient: false }] },
  ];
  const result = scoreCartStores(entries, 3);
  assert.equal(result[0].allSufficient, true);  // 399: 2/2
  assert.equal(result[1].allSufficient, false); // 026: 1/2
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
  assert.throws(() => FindBestStoreForCartInput.parse({ items: [] }));
});

// ── ListStoresInput schema ────────────────────────────────────────────────────

test("listStores schema — parses without countryCode", () => {
  const input = ListStoresInput.parse({});
  assert.equal(input.countryCode, undefined);
});

test("listStores schema — parses with countryCode and normalizes", () => {
  const input = ListStoresInput.parse({ countryCode: "ca" });
  assert.equal(input.countryCode, "CA");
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

// ── projectMultiItemStock includes eligibleForStockNotification ──────────────

test("projectMultiItemStock — stocked item includes eligibleForStockNotification", () => {
  const result = projectMultiItemStock(
    { availabilities: [makeAvailability("20522046", 10)], timestamp: "t" },
    ["20522046"]
  );
  assert.equal(result[0].eligibleForStockNotification, false);
});

test("projectMultiItemStock — not-stocked item has eligibleForStockNotification null", () => {
  const result = projectMultiItemStock(
    { availabilities: [], errors: [{ code: 404, message: "Not found", details: { itemNo: "99999999" } }], timestamp: "t" },
    ["99999999"]
  );
  assert.equal(result[0].eligibleForStockNotification, null);
});

test("projectMultiItemStock — 405 store error has eligibleForStockNotification null", () => {
  const result = projectMultiItemStock(
    { availabilities: null, errors: [{ code: 405, message: "Store not found" }], timestamp: "t" },
    ["20522046"]
  );
  assert.equal(result[0].eligibleForStockNotification, null);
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
  });
});

test("countries — defaultLangCode falls back to en for unknown countries", () => {
  assert.equal(defaultLangCode("NO"), "no");
  assert.equal(defaultLangCode("US"), "en");
  assert.equal(defaultLangCode("KR"), "ko");
  assert.equal(defaultLangCode("MX"), "en");
  assert.equal(defaultLangCode(""), "en");
});

test("countries — isCountryCode is a type guard over COUNTRY_CODES", () => {
  assert.equal(isCountryCode("NO"), true);
  assert.equal(isCountryCode("no"), false);
  assert.equal(isCountryCode("MX"), false);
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
  for (const id of REMOVED_SINCE_V162) assert.equal(storeLabel(id), undefined, `${id} is gone`);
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

test("stores — no duplicate store IDs", () => {
  const ids = allStoreIds();
  assert.equal(new Set(ids).size, ids.length);
});

// ── country enum and langCode defaults ────────────────────────────────────────

test("ListStoresInput — accepts lowercase no and normalises to NO", () => {
  assert.equal(ListStoresInput.parse({ countryCode: "no" }).countryCode, "NO");
  assert.equal(ListStoresInput.parse({ countryCode: "CA" }).countryCode, "CA");
  assert.equal(ListStoresInput.parse({ countryCode: "kr" }).countryCode, "KR");
});

test("ListStoresInput — rejects countries outside the catalog", () => {
  assert.throws(() => ListStoresInput.parse({ countryCode: "MX" }));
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
  assert.equal(SearchProductsInput.parse({ query: "billy", countryCode: "MX" }).langCode, "en");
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

test("projectStock — inRange true passes through with quantity", () => {
  const result = projectStock(withRange(true, 7));
  assert.equal(result.inRange, true);
  assert.equal(result.quantity, 7);
});

test("projectStock — inRange is null when the API omits range", () => {
  assert.equal(projectStock(makeStockResponse()).inRange, null);
  assert.equal(projectStock(makeStockResponse({ availabilities: [] })).inRange, null);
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
    const res = await checkCartAvailabilityTool.handler({ storeId: "095", items: [{ itemNo: "20522046", quantity: 1 }] });
    const out = JSON.parse(res.content[0].text) as {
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

test("checkStockResponse returns today's stock response unchanged", () => {
  const body: unknown = makeStockResponse();
  assert.equal(checkStockResponse(body), body);
  assert.deepEqual(projectStock(checkStockResponse(body)), {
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

test("checkStockResponse accepts null availabilities with a 405 error", () => {
  const body: unknown = makeStockResponse({
    availabilities: null,
    errors: [{ code: 405, message: "ClassUnitCode doesn't exist" }],
  });
  assert.equal(checkStockResponse(body), body);
});

test("checkStockResponse accepts an item with no availability and inRange false", () => {
  const body: unknown = withRange(false);
  assert.equal(checkStockResponse(body), body);
});

test("checkStockResponse accepts an empty availabilities array and absent errors", () => {
  const body: unknown = makeStockResponse({ availabilities: [] });
  assert.doesNotThrow(() => checkStockResponse(body));
});

test("checkStockResponse names a renamed cashCarry key", () => {
  const item = makeStockResponse().availabilities![0];
  const body: unknown = {
    ...makeStockResponse(),
    availabilities: [{ ...item, buyingOption: { cashAndCarry: item.buyingOption.cashCarry } }],
  };
  assert.throws(
    () => checkStockResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message === "IKEA stock response changed: availabilities.0.buyingOption.cashCarry is missing"
  );
});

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

test("checkStockResponse ignores unknown fields at every level", () => {
  const body: unknown = {
    extra: 1,
    availabilities: [
      {
        extra: 1,
        availableForCashCarry: true,
        buyingOption: {
          extra: 1,
          cashCarry: {
            extra: 1,
            availability: {
              extra: 1,
              quantity: 42,
              probability: { extra: 1, thisDay: { extra: 1, messageType: "HIGH_IN_STOCK" } },
            },
            eligibleForStockNotification: false,
            range: { inRange: true, extra: 1 },
          },
        },
        itemKey: { itemNo: "20522046", extra: 1 },
      },
    ],
    errors: [{ code: 404, message: "Not found", extra: 1, details: { itemNo: "20522046", extra: 1 } }],
  };
  const before = structuredClone(body);
  assert.equal(checkStockResponse(body), body);
  assert.deepEqual(body, before);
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

test("checkSearchResponse returns today's search response unchanged", () => {
  const body = makeSearchResponse();
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse ignores unknown fields at every level", () => {
  const body: unknown = {
    extra: 1,
    searchResultPage: {
      extra: 1,
      products: {
        extra: 1,
        main: {
          extra: 1,
          moreToken: "t",
          filters: [],
          max: 1,
          items: [
            {
              type: "PRODUCT",
              extra: 1,
              product: { ...makeSearchProduct(), extra: 1, salesPrice: { currencyCode: "USD", numeral: 79, extra: 1 } },
            },
          ],
        },
      },
    },
  };
  const before = structuredClone(body);
  assert.equal(checkSearchResponse(body), body);
  assert.deepEqual(body, before);
});

test("checkSearchResponse accepts a query with no results", () => {
  const body = makeSearchResponse([], 0);
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse accepts an item with no product", () => {
  const body = makeSearchResponse([{ type: "CONTENT", label: "x" }]);
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse accepts an item whose product is null", () => {
  const body = makeSearchResponse([{ type: "PRODUCT", product: null }]);
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse accepts a product with no reviews", () => {
  const body = searchBodyWithProduct({ ...makeSearchProduct(), ratingValue: null, ratingCount: null });
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse accepts a product without validDesignText and itemMeasureReferenceText", () => {
  const product = makeSearchProduct();
  delete product.validDesignText;
  delete product.itemMeasureReferenceText;
  const body = searchBodyWithProduct(product);
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse accepts validDesignText and itemMeasureReferenceText as null", () => {
  const body = searchBodyWithProduct({ ...makeSearchProduct(), validDesignText: null, itemMeasureReferenceText: null });
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse names a variant without itemNo", () => {
  const { itemNo, ...variant } = makeSearchVariants()[0];
  assert.throws(
    () => checkSearchResponse(searchBodyWithVariants([variant])),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message ===
        "IKEA search response changed: searchResultPage.products.main.items.0.product.gprDescription.variants.0.itemNo is missing"
  );
});

test("checkSearchResponse names a missing items array", () => {
  const body = { searchResultPage: { products: { main: { start: 0, end: 0, max: 0 } } } };
  assert.throws(
    () => checkSearchResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message === "IKEA search response changed: searchResultPage.products.main.items is missing"
  );
});

test("checkSearchResponse names salesPrice.numeral when it is missing", () => {
  const body = searchBodyWithProduct({ ...makeSearchProduct(), salesPrice: { currencyCode: "USD" } });
  assert.throws(
    () => checkSearchResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message ===
        "IKEA search response changed: searchResultPage.products.main.items.0.product.salesPrice.numeral is missing"
  );
});

test("checkSearchResponse names name when it is a number and keeps the value out of the message", () => {
  const body = searchBodyWithProduct({ ...makeSearchProduct(), name: 98765 });
  assert.throws(
    () => checkSearchResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      /^IKEA search response changed: searchResultPage\.products\.main\.items\.0\.product\.name: /.test(err.message) &&
      !err.message.includes("98765")
  );
});

test("checkSearchResponse accepts a product that IKEA sends without rating keys", () => {
  const product = makeSearchProduct();
  delete product.ratingValue;
  delete product.ratingCount;
  const body = searchBodyWithProduct(product);
  assert.equal(checkSearchResponse(body), body);
});

test("checkSearchResponse names ratingValue when it is not a number", () => {
  const body = searchBodyWithProduct({ ...makeSearchProduct(), ratingValue: "4.5" });
  assert.throws(
    () => checkSearchResponse(body),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message.startsWith("IKEA search response changed: searchResultPage.products.main.items.0.product.ratingValue")
  );
});

test("checkSearchResponse rejects a response that is not an object", () => {
  assert.throws(
    () => checkSearchResponse([]),
    (err: unknown) =>
      err instanceof UpstreamShapeError &&
      err.message.startsWith("IKEA search response changed: response: ")
  );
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

test("search_products still answers a search response in today's shape", async () => {
  const body = makeSearchResponse();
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

test("search_products answers null color and size when IKEA leaves them out", async () => {
  const product = makeSearchProduct();
  delete product.validDesignText;
  delete product.itemMeasureReferenceText;
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithProduct(product))));
  try {
    const result = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    const item = JSON.parse(result.content[0].text).items[0];
    assert.equal(item.designText, null);
    assert.equal(item.measureText, null);
  } finally {
    fetchMock.mock.restore();
  }
});

test("search_products and get_product_details answer a product without a rating, with null rating fields", async () => {
  const product = makeSearchProduct();
  delete product.ratingValue;
  delete product.ratingCount;
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(searchBodyWithProduct(product))));
  try {
    const search = (await callTool("search_products", { query: "billy" })) as ToolCallResult;
    assert.notEqual(search.isError, true);
    const item = JSON.parse(search.content[0].text).items[0];
    assert.equal(item.ratingValue, null);
    assert.equal(item.ratingCount, null);

    const details = (await callTool("get_product_details", { itemNo: String(product.itemNo) })) as ToolCallResult;
    assert.notEqual(details.isError, true);
    const parsed = JSON.parse(details.content[0].text);
    assert.equal(parsed.ratingValue, null);
    assert.equal(parsed.ratingCount, null);
  } finally {
    fetchMock.mock.restore();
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
    assert.ok(!result.content[0].text.includes("quantity"));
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
  const res = await listStoresTool.handler(args);
  return JSON.parse(res.content[0].text) as { stores: { storeId: string; storeLabel: string; countryCode: string }[] };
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
  assert.equal(stores.length, 341);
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
  assert.equal(stores.filter((s) => s.countryCode === "ES").length, 22);
  assert.equal(stores.filter((s) => s.countryCode === "NL").length, 13);
  assert.equal(stores.filter((s) => s.countryCode === "PL").length, 13);
  assert.equal(stores.filter((s) => s.countryCode === "DK").length, 6);
  assert.equal(stores.filter((s) => s.countryCode === "FI").length, 6);
  assert.equal(stores.filter((s) => s.countryCode === "JP").length, 12);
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

test("tool schemas — every countryCode enum and description lists every country", () => {
  assert.ok(COUNTRY_CODES.includes("KR"));
  for (const tool of [listStoresTool, compareStoreStockTool, findBestStoreForItemTool, findBestStoreForCartTool, findNearbyStoresTool]) {
    const prop = (tool.inputSchema.properties as unknown as Record<string, { enum?: string[] }>).countryCode;
    assert.deepEqual(prop.enum, [...COUNTRY_CODES], `${tool.name} countryCode enum`);
  }
  for (const tool of [listStoresTool, compareStoreStockTool, findBestStoreForItemTool, findBestStoreForCartTool]) {
    for (const cc of COUNTRY_CODES) assert.match(tool.description, new RegExp(`'${cc}'`), `${tool.name} description names ${cc}`);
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

test("callTool rejects an unknown tool name as a protocol error", async () => {
  await assert.rejects(() => callTool("no_such_tool", {}), /Unknown tool: no_such_tool/);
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
    { code: "invalid_type", expected: "object", received: "undefined", path: ["availabilities", 0, "buyingOption", "cashCarry"], message: "Required" },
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

test("UpstreamShapeError reports a wrong type with the field path and the zod message", () => {
  const cause = new ZodError([
    {
      code: "invalid_type",
      expected: "number",
      received: "string",
      path: ["availabilities", 0, "buyingOption", "cashCarry", "availability", "quantity"],
      message: "Expected number, received string",
    },
  ]);
  assert.equal(
    new UpstreamShapeError("stock", cause).message,
    "IKEA stock response changed: availabilities.0.buyingOption.cashCarry.availability.quantity: Expected number, received string"
  );
});

test("UpstreamShapeError names the response itself when the failing path is empty", () => {
  const cause = new ZodError([
    { code: "invalid_type", expected: "object", received: "array", path: [], message: "Expected object, received array" },
  ]);
  assert.equal(
    new UpstreamShapeError("search", cause).message,
    "IKEA search response changed: response: Expected object, received array"
  );
});

test("UpstreamShapeError reports only the first failing field", () => {
  const cause = new ZodError([
    { code: "invalid_type", expected: "array", received: "undefined", path: ["availabilities"], message: "Required" },
    { code: "custom", path: ["errors"], message: "bad errors" },
  ]);
  const message = new UpstreamShapeError("stock", cause).message;
  assert.equal(message, "IKEA stock response changed: availabilities is missing");
  assert.ok(!message.includes("errors"));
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

test("toToolError reports a changed IKEA response as an upstream failure, not invalid input", () => {
  const result = toToolError("check_store_stock", new UpstreamShapeError("stock", missingCashCarry()));
  assert.equal(result.isError, true);
  assert.equal(
    result.content[0].text,
    "check_store_stock failed: IKEA stock response changed: availabilities.0.buyingOption.cashCarry is missing. This server needs an update."
  );
  assert.ok(!result.content[0].text.includes("Invalid input"));
});

test("toToolError still reports a ZodError from tool input as invalid input", () => {
  const err = new ZodError([{ code: "custom", path: ["itemNo"], message: "bad item number" }]);
  assert.match(toToolError("check_store_stock", err).content[0].text, /^Invalid input for check_store_stock: itemNo: bad item number/);
});

test("every listed tool is annotated read-only with a title; only the catalog tools are closed-world", () => {
  const listed = listTools();
  assert.equal(listed.length, 10);
  for (const tool of listed) {
    assert.ok(tool.annotations.title, `${tool.name} has a title`);
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
    assert.equal(tool.annotations.destructiveHint, false, tool.name);
    assert.equal(tool.annotations.openWorldHint, !["list_stores", "find_nearby_stores"].includes(tool.name), tool.name);
  }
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
    FI: [59.7, 70.1, 20.5, 31.6], JP: [24.0, 45.6, 122.9, 145.9],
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
    const out = JSON.parse((await findNearbyStoresTool.handler({ latitude: OSLO.lat, longitude: OSLO.lon, maxResults: 2 })).content[0].text);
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

test("tool schemas — the ranking tools say a place is required, without anyOf or oneOf at the top level", () => {
  for (const tool of [findBestStoreForItemTool, findBestStoreForCartTool]) {
    const schema = tool.inputSchema as Record<string, unknown>;
    assert.equal(schema.anyOf ?? schema.oneOf ?? schema.allOf, undefined, tool.name);
    assert.match(tool.description, /needs near, countryCode or storeIds/, tool.name);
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

test("find_best_store_for_item ranks stores by quantity and cuts at maxResults as before", async () => {
  const qty: Record<string, number> = { "256": 5, "149": 30, "216": 30, "039": 12 };
  const out = await callStockTool(
    "find_best_store_for_item",
    { itemNo: "20522046", storeIds: ["256", "149", "216", "039"], maxResults: 3 },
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

test("with near, a left-out store carries its distance", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(ANSWER_BY_STORE["026"])));
  try {
    const out = JSON.parse(
      (await findBestStoreForItemTool.handler({ itemNo: "20522046", near: { latitude: TORONTO.lat, longitude: TORONTO.lon }, nearestStores: 2 }))
        .content[0].text
    );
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
    const out = JSON.parse(
      (await findBestStoreForItemTool.handler({ itemNo: "20522046", near: { latitude: TORONTO.lat, longitude: TORONTO.lon }, nearestStores: 3 })).content[0].text
    );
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
    const rows = JSON.parse((await findBestStoreForItemTool.handler({ itemNo: "20522046", storeIds: ["399", "026"] })).content[0].text).stores;
    assert.deepEqual(Object.keys(rows[0]), ["storeId", "storeLabel", "availableForCashCarry", "quantity", "messageType"]);
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_cart with near ranks equally good stores nearest first", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const rows = JSON.parse(
      (
        await findBestStoreForCartTool.handler({
          items: [{ itemNo: "20522046", quantity: 1 }],
          near: { latitude: TORONTO.lat, longitude: TORONTO.lon },
          nearestStores: 4,
          maxResults: 4,
        })
      ).content[0].text
    ).stores;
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

test("resolveTargets with near and no maxDistanceKm still searches nearestStores stores", () => {
  const { storeIds, distances } = resolveTargets({ near: NEAR_TORONTO, nearestStores: 5 });
  assert.equal(storeIds.length, 5);
  assert.equal(distances.size, 5);
});

test("resolveTargets with a maxDistanceKm no store is within returns no stores and no distances", () => {
  const { storeIds, distances } = resolveTargets({ near: NEAR_TORONTO, nearestStores: 5, maxDistanceKm: 0.1 });
  assert.deepEqual(storeIds, []);
  assert.equal(distances.size, 0);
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
    const result = await findBestStoreForItemTool.handler({ itemNo: "20522046", near: NEAR_TORONTO, maxDistanceKm: 0.1 });
    assert.deepEqual(JSON.parse(result.content[0].text), { stores: [], searched: 0, leftOut: [] });
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});

test("find_best_store_for_cart returns an empty list without calling IKEA when no store is within maxDistanceKm", async () => {
  const fetchMock = mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(makeStockResponse())));
  try {
    const result = await findBestStoreForCartTool.handler({
      items: [{ itemNo: "20522046", quantity: 1 }],
      near: NEAR_TORONTO,
      maxDistanceKm: 0.1,
    });
    assert.deepEqual(JSON.parse(result.content[0].text), { stores: [], searched: 0, leftOut: [] });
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

test("tool schemas — maxDistanceKm is optional on the ranking tools", () => {
  for (const tool of [findBestStoreForItemTool, findBestStoreForCartTool]) {
    assert.equal(tool.inputSchema.required.includes("maxDistanceKm"), false, `${tool.name} maxDistanceKm required`);
  }
});

function sectionBetween(text: string, start: string, end: string): string {
  const from = text.indexOf(start);
  assert.ok(from !== -1, `marker not found: ${start}`);
  const to = text.indexOf(end, from + start.length);
  assert.ok(to !== -1, `marker not found after "${start}": ${end}`);
  return text.slice(from, to);
}

test("docs — README explains maxDistanceKm under Finding stores by place", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = sectionBetween(readme, "## Finding stores by place", "## How it is built");
  assert.ok(section.includes("maxDistanceKm"));
});

test("docs — README parameter tables of the ranking tools list maxDistanceKm", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const itemTool = sectionBetween(readme, "### `find_best_store_for_item`", "### `check_cart_availability`");
  assert.ok(itemTool.includes("| `maxDistanceKm` |"));
  const cartTool = sectionBetween(readme, "### `find_best_store_for_cart`", "## Example workflows");
  assert.ok(cartTool.includes("| `maxDistanceKm` |"));
});

test("docs — CHANGELOG lists maxDistanceKm under 1.10.0 above 1.9.0", () => {
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  const release = sectionBetween(changelog, "## 1.10.0", "## 1.9.0");
  assert.ok(release.includes("maxDistanceKm"));
});

test("docs — README mentions the stock response check under How it is built", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = sectionBetween(readme, "## How it is built", "## Limitations");
  assert.ok(section.includes("stock response"));
});

function changelogOf1110(): string {
  const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
  return sectionBetween(changelog, "## 1.11.0", "## 1.10.0");
}

test("docs — CHANGELOG lists the stock response check under 1.11.0", () => {
  assert.ok(changelogOf1110().includes("stock response"));
});

test("docs — README mentions the search response check under How it is built", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = sectionBetween(readme, "## How it is built", "## Limitations");
  assert.ok(section.includes("search response"));
});

test("docs — CHANGELOG lists the search response check under 1.11.0", () => {
  assert.ok(changelogOf1110().includes("search response"));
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

test("docs — README shows docs/demo.svg before the first section", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const intro = readme.slice(0, readme.indexOf("\n## "));
  assert.ok(intro.includes('<img src="docs/demo.svg"'));
});

// The tool whose README section holds each tool's Output example, and a call that reaches the IKEA mock.
// compare_store_stock has no example of its own: its README says the rows have the check_store_stock shape.
const OUTPUT_EXAMPLE_CALLS: { tool: string; example: string; args: object; body: unknown }[] = [
  { tool: "search_products", example: "search_products", args: { query: "BILLY" }, body: searchBodyWithVariants() },
  { tool: "get_product_details", example: "get_product_details", args: { itemNo: "20522046" }, body: searchBodyWithVariants() },
  { tool: "list_stores", example: "list_stores", args: { countryCode: "NO" }, body: {} },
  { tool: "find_nearby_stores", example: "find_nearby_stores", args: { latitude: 43.65, longitude: -79.38 }, body: {} },
  ...[
    { tool: "check_store_stock", example: "check_store_stock", args: { itemNo: "20522046", storeId: "256" } },
    { tool: "compare_store_stock", example: "check_store_stock", args: { itemNo: "20522046", storeIds: ["256", "149"] } },
    { tool: "check_multi_item_stock", example: "check_multi_item_stock", args: { storeId: "256", itemNos: ["20522046"] } },
    { tool: "check_cart_availability", example: "check_cart_availability", args: { storeId: "256", items: [{ itemNo: "20522046" }] } },
  ].map((call) => ({ ...call, body: { ...makeStockResponse(), salesLocations: [salesLocationsOf("20522046", [AISLE_AND_BIN_LOCATION])] } })),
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
    const output = await callStockTool(tool, args, body);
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
