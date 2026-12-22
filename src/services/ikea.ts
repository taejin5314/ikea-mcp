import { z } from "zod";
import { fetchJson } from "../utils/http.js";
import { NoItemError, NoSiteError, UpstreamShapeError } from "../utils/errors.js";

const SEARCH_BASE = "https://sik.search.blue.cdtapps.com";
const STOCK_BASE = "https://api.ingka.ikea.com/cia/availabilities";

// Confirmed public client ID (no secret required)
const STOCK_CLIENT_ID = "b6c117e5-ae61-4ef5-b4cc-e0b1e37f0631";

// ── Search types (confirmed from live API 2026-03-11) ────────────────────────

interface SearchSalesPrice {
  currencyCode: string;
  numeral: number;
  // TODO: full `current` display object not typed — not needed for MVP
}

/** Another color of a product, as IKEA lists it in the product's gprDescription. */
interface SearchVariant {
  itemNo: string;
  validDesignText?: string | null;
  itemMeasureReferenceText?: string | null;
  salesPrice: SearchSalesPrice;
}

interface SearchProduct {
  id: string;
  itemNo: string;
  itemNoGlobal: string;
  name: string;
  typeName: string;
  itemMeasureReferenceText?: string | null;
  mainImageUrl?: string | null;
  pipUrl: string;
  onlineSellable: boolean;
  lastChance: boolean;
  ratingValue?: number | null;
  ratingCount?: number | null;
  salesPrice: SearchSalesPrice;
  validDesignText?: string | null;
  gprDescription?: { numberOfVariants?: number | null; variants?: SearchVariant[] | null } | null;
  // TODO: colors, badge, categoryPath not typed
}

interface SearchResultItem {
  type: string; // "PRODUCT" observed; other types possible
  product: SearchProduct;
  // TODO: actionTokens, isBreakout not typed
}

interface SearchResultMain {
  items: SearchResultItem[];
  start: number;
  end: number;
  max: number;
  moreToken?: string | null; // left out by the live API (observed 2026-11-14)
}

interface SearchResultPage {
  searchPhrase: string;
  products: {
    main: SearchResultMain;
    // TODO: filters, sortOrders, shelves not typed
  };
  // TODO: didYouMean, relatedSearches, retiredProducts not typed
}

export interface SearchResponse {
  searchResultPage: SearchResultPage;
  // TODO: usergroup, testActivationTriggers not typed
}

// ── Stock types (confirmed from live API 2026-03-11) ─────────────────────────

interface StockProbabilityLevel {
  messageType: string; // e.g. "HIGH_IN_STOCK"
  // TODO: colour (rgbDec, rgbHex, token) not typed — not needed for MVP
}

interface StockAvailability {
  quantity: number;
  updateDateTime: string;
  probability: {
    thisDay: StockProbabilityLevel;
    // TODO: other probability levels (inStore etc.) not confirmed
  };
  /** Left out when no delivery is planned. A date can be in the past and a quantity can be 0 (live, 2026-12-03). */
  restocks?: StockRestock[];
}

interface StockRestock {
  earliestDate: string; // "2026-12-03"
  latestDate: string;
  quantity: number;
  reliability: string; // "HIGH" observed
}

interface StockName {
  name: string;
}

interface StockSalesLocation {
  type: string; // "AISLE_AND_BIN", "DEPARTMENT" or "CONTACT_STAFF" observed
  division: string; // "SELF_SERVE", "MARKET_HALL", "SHOWROOM", "WAREHOUSE" or "OTHER" observed
  divisionNames?: StockName[];
  department?: { names: StockName[] }; // with type DEPARTMENT
  aisleAndBin?: { aisle: string; bin: string }; // with type AISLE_AND_BIN
}

interface StockItemSalesLocations {
  itemKey: { itemNo: string };
  /** Left out for some items (live, 2026-12-03). */
  salesLocations?: StockSalesLocation[];
}

interface StockCashCarry {
  availability?: StockAvailability; // omitted when range.inRange is false
  availableForCashCarry?: boolean; // observed at top-level availability; repeated here
  eligibleForStockNotification: boolean;
  unitOfMeasure: string;
  updateDateTime: string;
  /** inRange false = item not sold at this store / in this market; availability is then omitted. */
  range?: { inRange: boolean };
  // TODO: tags not typed
}

interface StockAvailabilityItem {
  availableForCashCarry: boolean;
  availableForClickCollect: boolean;
  buyingOption: {
    cashCarry: StockCashCarry;
    // TODO: clickCollect, homeDelivery range objects not typed
  };
  classUnitKey: {
    classUnitCode: string;
    classUnitType: string; // "STO" observed
  };
  itemKey: {
    itemNo: string;
    itemType: string; // "ART" observed
  };
}

interface StockError {
  // Confirmed: 404 = item not stocked at this store | 405 = store ID does not exist
  code: number;
  message: string;
  details?: { itemNo?: string; classUnitCode?: string; classUnitType?: string };
}

export interface StockResponse {
  /** Left out, not null, when the store does not exist: the live API then answers only `errors` (405). */
  availabilities?: StockAvailabilityItem[] | null;
  errors?: StockError[];
  /** Asked for with expand=SalesLocations; one entry per item that has a place in the store. */
  salesLocations?: StockItemSalesLocations[];
  timestamp: string;
  // TODO: traceId not typed — not needed for MVP
}

// ── Stock response check ─────────────────────────────────────────────────────
// The schema lists only the fields this server reads; unknown fields are ignored.

const StockAvailabilitySchema = z.object({
  quantity: z.number(),
  probability: z.object({ thisDay: z.object({ messageType: z.string() }) }),
  restocks: z
    .array(z.object({ earliestDate: z.string(), latestDate: z.string(), quantity: z.number(), reliability: z.string() }))
    .optional(),
});

const StockNamesSchema = z.array(z.object({ name: z.string() }));

const StockSalesLocationSchema = z.object({
  type: z.string(),
  division: z.string(),
  divisionNames: StockNamesSchema.optional(),
  department: z.object({ names: StockNamesSchema }).optional(),
  aisleAndBin: z.object({ aisle: z.string(), bin: z.string() }).optional(),
});

const StockItemSalesLocationsSchema = z.object({
  itemKey: z.object({ itemNo: z.string() }),
  salesLocations: z.array(StockSalesLocationSchema).optional(),
});

const StockCashCarrySchema = z.object({
  availability: StockAvailabilitySchema.optional(),
  eligibleForStockNotification: z.boolean(),
  range: z.object({ inRange: z.boolean() }).optional(),
});

const StockAvailabilityItemSchema = z.object({
  availableForCashCarry: z.boolean(),
  buyingOption: z.object({ cashCarry: StockCashCarrySchema }),
  itemKey: z.object({ itemNo: z.string() }),
});

const StockErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
  details: z.object({ itemNo: z.string().optional() }).optional(),
});

// An unknown store is answered with `errors` alone, so `availabilities` may be left out; a response with neither
// is not one this server knows.
const StockResponseSchema = z
  .object({
    availabilities: z.array(StockAvailabilityItemSchema).nullish(),
    errors: z.array(StockErrorSchema).optional(),
    salesLocations: z.array(StockItemSalesLocationsSchema).optional(),
  })
  .refine((r) => r.availabilities !== undefined || r.errors !== undefined, {
    message: "neither availabilities nor errors is present",
  });

/**
 * Returns IKEA's stock response unchanged.
 * Throws UpstreamShapeError when it is not the shape this server reads.
 */
export function checkStockResponse(json: unknown): StockResponse {
  const parsed = StockResponseSchema.safeParse(json);
  if (!parsed.success) throw new UpstreamShapeError("stock", parsed.error);
  // This line stops compiling if the interface and the schema disagree.
  return (json as StockResponse) satisfies z.infer<typeof StockResponseSchema>;
}

// ── Search response check ────────────────────────────────────────────────────
// The schema lists only the fields this server reads; unknown fields are ignored.

const SearchSalesPriceSchema = z.object({ numeral: z.number(), currencyCode: z.string() });

const SearchVariantSchema = z.object({
  itemNo: z.string(),
  validDesignText: z.string().nullish(),
  itemMeasureReferenceText: z.string().nullish(),
  salesPrice: SearchSalesPriceSchema,
});

const SearchProductSchema = z.object({
  itemNo: z.string(),
  itemNoGlobal: z.string(),
  name: z.string(),
  typeName: z.string(),
  pipUrl: z.string(),
  // A new product can be listed before IKEA has a photo of it; the key is then left out (issue #32).
  mainImageUrl: z.string().nullish(),
  // A product with no reviews has null ratings, or no rating keys at all (live, 2026-12-03).
  ratingValue: z.number().nullish(),
  ratingCount: z.number().nullish(),
  // projectProduct answers null when either is absent.
  validDesignText: z.string().nullish(),
  itemMeasureReferenceText: z.string().nullish(),
  salesPrice: SearchSalesPriceSchema,
  // IKEA groups a product's other colors here; a product with one color has an empty list.
  // It lists at most six and sends the number of all of them in numberOfVariants (live, 2026-12-22).
  gprDescription: z.object({ numberOfVariants: z.number().nullish(), variants: z.array(SearchVariantSchema).nullish() }).nullish(),
});

// Items such as type "CONTENT" carry no product; the tools skip them.
const SearchResultItemSchema = z.object({ product: SearchProductSchema.nullish() });

const SearchResponseSchema = z.object({
  searchResultPage: z.object({
    products: z.object({ main: z.object({ max: z.number(), items: z.array(SearchResultItemSchema) }) }),
  }),
});

/** Returns IKEA's search response unchanged. Throws UpstreamShapeError when it is not the shape this server reads. */
export function checkSearchResponse(json: unknown): SearchResponse {
  const parsed = SearchResponseSchema.safeParse(json);
  if (!parsed.success) throw new UpstreamShapeError("search", parsed.error);
  // This line stops compiling if the interface and the schema disagree.
  return (json as SearchResponse) satisfies z.infer<typeof SearchResponseSchema>;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function annotateStockErrors(errors: StockResponse["errors"]) {
  return errors?.map((e) => ({
    ...e,
    meaning: e.code === 404 ? "item not stocked at this store" : e.code === 405 ? "store ID does not exist" : "unknown",
  }));
}

function projectSalesLocation(l: StockSalesLocation) {
  return {
    type: l.type,
    division: l.division,
    area: l.department?.names[0]?.name ?? l.divisionNames?.[0]?.name ?? null,
    aisle: l.aisleAndBin?.aisle ?? null,
    bin: l.aisleAndBin?.bin ?? null,
  };
}

/** `a` is undefined when IKEA sent no availability for the item. */
function projectAvailability(result: StockResponse, a: StockAvailabilityItem | undefined) {
  const cashCarry = a?.buyingOption?.cashCarry;
  const locations = a && result.salesLocations?.find((s) => s.itemKey.itemNo === a.itemKey.itemNo)?.salesLocations;
  return {
    availableForCashCarry: a?.availableForCashCarry ?? false,
    inRange: cashCarry?.range?.inRange ?? null,
    quantity: cashCarry?.availability?.quantity ?? null,
    messageType: cashCarry?.availability?.probability?.thisDay?.messageType ?? null,
    eligibleForStockNotification: cashCarry?.eligibleForStockNotification ?? null,
    restocks: (cashCarry?.availability?.restocks ?? []).map(({ earliestDate, latestDate, quantity, reliability }) => ({
      earliestDate,
      latestDate,
      quantity,
      reliability,
    })),
    salesLocations: (locations ?? []).map(projectSalesLocation),
  };
}

export function projectStock(result: StockResponse) {
  return {
    ...projectAvailability(result, result.availabilities?.[0]),
    errors: annotateStockErrors(result.errors) ?? [],
  };
}

export function projectMultiItemStock(result: StockResponse, itemNos: string[]) {
  // Build lookup maps
  const byItemNo = new Map<string, StockAvailabilityItem>();
  for (const a of result.availabilities ?? []) {
    byItemNo.set(a.itemKey.itemNo, a);
  }
  const errorByItemNo = new Map<string, StockError>();
  for (const e of result.errors ?? []) {
    if (e.details?.itemNo) errorByItemNo.set(e.details.itemNo, e);
  }
  // 405 = store doesn't exist — applies to all items
  const storeError = result.errors?.find((e) => e.code === 405);

  return itemNos.map((itemNo) => {
    if (storeError) {
      return {
        itemNo,
        ...projectAvailability(result, undefined),
        errors: [{ ...storeError, meaning: "store ID does not exist" }],
      };
    }
    const a = byItemNo.get(itemNo);
    if (a) {
      return { itemNo, ...projectAvailability(result, a), errors: [] as typeof annotatedNotStocked };
    }
    const itemErr = errorByItemNo.get(itemNo);
    const annotatedNotStocked = [
      itemErr
        ? { ...itemErr, meaning: itemErr.code === 404 ? "item not stocked at this store" : "unknown" }
        : { code: 404, message: "Not found", meaning: "item not stocked at this store" },
    ];
    return { itemNo, ...projectAvailability(result, undefined), errors: annotatedNotStocked };
  });
}

// ── Product projection ────────────────────────────────────────────────────────

function projectVariant(v: SearchVariant) {
  return {
    itemNo: v.itemNo,
    designText: v.validDesignText ?? null,
    measureText: v.itemMeasureReferenceText ?? null,
    salesPrice: { amount: v.salesPrice.numeral, currencyCode: v.salesPrice.currencyCode },
  };
}

export function projectProduct(p: SearchProduct) {
  return {
    itemNo: p.itemNo,
    name: p.name,
    typeName: p.typeName,
    salesPrice: { amount: p.salesPrice.numeral, currencyCode: p.salesPrice.currencyCode },
    pipUrl: p.pipUrl,
    designText: p.validDesignText ?? null,
    measureText: p.itemMeasureReferenceText ?? null,
    variants: (p.gprDescription?.variants ?? []).map(projectVariant),
    numberOfVariants: p.gprDescription?.numberOfVariants ?? null,
    ratingValue: p.ratingValue ?? null,
    ratingCount: p.ratingCount ?? null,
    imageUrl: p.mainImageUrl ?? null,
  };
}

// ── Service functions ─────────────────────────────────────────────────────────

export async function searchProducts(
  query: string,
  countryCode: string,
  langCode: string,
  size: number
): Promise<SearchResponse> {
  // Correct endpoint: /search-result-page (not /search — returns 404)
  const url =
    `${SEARCH_BASE}/${countryCode}/${langCode}/search-result-page` +
    `?q=${encodeURIComponent(query)}&size=${size}`;
  const json = await fetchJson<unknown>(url, { "User-Agent": "Mozilla/5.0" }).catch((err: unknown) => {
    throw (err as { status?: number }).status === 404 ? new NoSiteError(countryCode, langCode) : err;
  });
  return checkSearchResponse(json);
}

export async function getProductDetails(
  itemNo: string,
  countryCode: string,
  langCode: string
): Promise<ReturnType<typeof projectProduct>> {
  const result = await searchProducts(itemNo, countryCode, langCode, 5);
  const items = result.searchResultPage.products.main.items;
  const match = items.find(
    (i) => i.product?.itemNo === itemNo || i.product?.itemNoGlobal === itemNo
  );
  if (!match) {
    throw new NoItemError(itemNo, countryCode);
  }
  return projectProduct(match.product);
}

export async function getMultiItemStock(
  itemNos: string[],
  storeId: string
): Promise<StockResponse> {
  const url =
    `${STOCK_BASE}/sto/${storeId}` +
    `?itemNos=${itemNos.map(encodeURIComponent).join(",")}&expand=StoresList,Restocks,SalesLocations`;
  return checkStockResponse(await fetchJson<unknown>(url, { "X-Client-Id": STOCK_CLIENT_ID }));
}

export async function getStoreStock(
  itemNo: string,
  storeId: string,
  // countryCode unused: endpoint path is /sto/{storeId}, country is implicit in storeId
  _countryCode: string
): Promise<StockResponse> {
  // classUnitType must be "sto" (not country code); "ru" exists but storeId maps to "sto"
  const url =
    `${STOCK_BASE}/sto/${storeId}` +
    `?itemNos=${encodeURIComponent(itemNo)}&expand=StoresList,Restocks,SalesLocations`;
  return checkStockResponse(await fetchJson<unknown>(url, { "X-Client-Id": STOCK_CLIENT_ID }));
}
