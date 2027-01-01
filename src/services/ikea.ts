import { z } from "zod";
import { failureReason, fetchJson, pMap, startCallTime } from "../utils/http.js";
import { NoItemError, NoSiteError, UpstreamShapeError } from "../utils/errors.js";
import { defaultLangCode, type CountryCode } from "../data/countries.js";

const SEARCH_BASE = "https://sik.search.blue.cdtapps.com";
const STOCK_BASE = "https://api.ingka.ikea.com/cia/availabilities";

// Confirmed public client ID (no secret required)
const STOCK_CLIENT_ID = "b6c117e5-ae61-4ef5-b4cc-e0b1e37f0631";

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
  /** Left out for some items (live, 2026-12-03), and for every set. */
  salesLocations?: StockSalesLocation[];
  /** The parts of a set (item type SPR), which has no place of its own. IKEA does not say how many of each (live, 2027-01-01). */
  childItems?: { itemKey: { itemNo: string }; salesLocations?: StockSalesLocation[] }[];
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
  childItems: z
    .array(z.object({ itemKey: z.object({ itemNo: z.string() }), salesLocations: z.array(StockSalesLocationSchema).optional() }))
    .optional(),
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

// ── Search response ──────────────────────────────────────────────────────────
// The schemas list only the fields this server reads; unknown fields are ignored.

const SearchSalesPriceSchema = z.object({
  numeral: z.number(),
  currencyCode: z.string(),
  // What kind of price it is: NONE, NEW_PRODUCT, NEW_LOWER_PRICE, DISCONTINUED_PRODUCT or one that projectPrice reads (live, 2027-01-01).
  tag: z.string().nullish(),
  // IKEA sends this price only written out, in parts: "89,900" and "", or "1.299" and "99".
  previous: z.object({ wholeNumber: z.string(), decimals: z.string().nullish() }).nullish(),
  validTo: z.string().nullish(), // "2027-02-16"
});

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

const SearchPageSchema = z.object({
  searchResultPage: z.object({
    products: z.object({ main: z.object({ max: z.number(), items: z.array(z.object({ product: z.unknown().optional() })) }) }),
  }),
});

type SearchSalesPrice = z.infer<typeof SearchSalesPriceSchema>;
type SearchVariant = z.infer<typeof SearchVariantSchema>;
type SearchProduct = z.infer<typeof SearchProductSchema>;

interface SearchPage {
  /** IKEA's count of all matching products. */
  total: number;
  products: SearchProduct[];
  /** What is wrong with each product this server could not read. */
  unreadable: UpstreamShapeError[];
}

/**
 * Reads IKEA's search response. One product with a missing field does not cost the caller the others.
 * Throws UpstreamShapeError when the page or every product on it is not the shape this server reads.
 */
function readSearchPage(json: unknown): SearchPage {
  const page = SearchPageSchema.safeParse(json);
  if (!page.success) throw new UpstreamShapeError("search", page.error);
  const { max, items } = page.data.searchResultPage.products.main;
  const products: SearchProduct[] = [];
  const unreadable: UpstreamShapeError[] = [];
  items.forEach(({ product }, index) => {
    // Items such as type "CONTENT" carry no product.
    if (product == null) return;
    const read = SearchProductSchema.safeParse(product);
    if (read.success) products.push(read.data);
    else unreadable.push(new UpstreamShapeError("search", read.error, ["searchResultPage", "products", "main", "items", index, "product"]));
  });
  if (products.length === 0 && unreadable.length > 0) throw unreadable[0];
  return { total: max, products, unreadable };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** This server's own code; the others are IKEA's. */
const NO_ANSWER = 0;

const ERROR_MEANINGS: Record<number, string> = {
  [NO_ANSWER]: "no usable answer from IKEA for this store; try again",
  404: "item not stocked at this store",
  405: "store ID does not exist",
};

function annotateStockError(e: StockError) {
  return { ...e, meaning: ERROR_MEANINGS[e.code] ?? "unknown" };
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
  const place = a && result.salesLocations?.find((s) => s.itemKey.itemNo === a.itemKey.itemNo);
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
    salesLocations: (place?.salesLocations ?? []).map(projectSalesLocation),
    ...(place?.childItems?.length
      ? { parts: place.childItems.map((c) => ({ itemNo: c.itemKey.itemNo, salesLocations: (c.salesLocations ?? []).map(projectSalesLocation) })) }
      : {}),
  };
}

export function projectStock(result: StockResponse) {
  return {
    ...projectAvailability(result, result.availabilities?.[0]),
    errors: (result.errors ?? []).map(annotateStockError),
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
  // An error that names no item is about the store, such as 405, so it applies to every item.
  const storeError = result.errors?.find((e) => !e.details?.itemNo);

  return itemNos.map((itemNo) => {
    const a = byItemNo.get(itemNo);
    const error = errorByItemNo.get(itemNo) ?? storeError ?? { code: 404, message: "Not found" };
    return { itemNo, ...projectAvailability(result, a), errors: a ? [] : [annotateStockError(error)] };
  });
}

// ── Product projection ────────────────────────────────────────────────────────

/** An offer's other price, and its last day. */
function offerTerms({ previous, validTo }: SearchSalesPrice) {
  const digits = (text: string) => text.replace(/\D/g, "");
  return {
    ...(previous ? { regularAmount: Number(`${digits(previous.wholeNumber)}.${digits(previous.decimals ?? "")}`) } : {}),
    ...(validTo ? { validTo } : {}),
  };
}

/** Says so when not everyone pays the amount, or not always, or not in the store. */
function projectPrice(p: SearchSalesPrice) {
  const price = { amount: p.numeral, currencyCode: p.currencyCode };
  if (p.tag === "FAMILY_PRICE") return { ...price, membersOnly: true, ...offerTerms(p) };
  if (p.tag === "TIME_RESTRICTED_OFFER") return { ...price, ...offerTerms(p) };
  if (p.tag === "LOWER_CURRENT_REGULAR_PRICE_IN_STORE") return { ...price, lowerInStore: true };
  return price;
}

function projectVariant(v: SearchVariant) {
  return {
    itemNo: v.itemNo,
    designText: v.validDesignText ?? null,
    measureText: v.itemMeasureReferenceText ?? null,
    salesPrice: projectPrice(v.salesPrice),
  };
}

export function projectProduct(p: SearchProduct) {
  return {
    itemNo: p.itemNo,
    name: p.name,
    typeName: p.typeName,
    salesPrice: projectPrice(p.salesPrice),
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

const SORT_BY = { lowestPrice: "PRICE_LOW_TO_HIGH", highestPrice: "PRICE_HIGH_TO_LOW", newest: "NEWEST", popular: "MOST_POPULAR" };
const NO_MAX_PRICE = 1e9;

export interface SearchFilters {
  /** Has to be a store of the country: for any other one IKEA finds nothing. */
  storeId?: string;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: keyof typeof SORT_BY;
}

/** The filters as IKEA's own site sends them. IKEA filters the items, not their variants. */
function filterParams({ storeId, minPrice, maxPrice, sortBy }: SearchFilters): string {
  const params = new URLSearchParams();
  if (storeId !== undefined) {
    params.set("store", storeId);
    params.set("f-availability", "AVAILABLE_IN_STORE");
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    // In hundredths, for a currency without them too. The upper end is not part of the range.
    const [from, to] = [minPrice ?? 0, maxPrice ?? NO_MAX_PRICE].map((price) => Math.round(price * 100));
    params.set("f-price-buckets", `PRICE_${from}_${to + 1}`);
  }
  if (sortBy !== undefined) params.set("sort", SORT_BY[sortBy]);
  return params.size > 0 ? `&${params}` : "";
}

export async function searchProducts(
  query: string,
  countryCode: string,
  langCode: string,
  size: number,
  filters: SearchFilters = {}
): Promise<SearchPage> {
  // Correct endpoint: /search-result-page (not /search — returns 404)
  const url =
    `${SEARCH_BASE}/${countryCode}/${langCode}/search-result-page` +
    `?q=${encodeURIComponent(query)}&size=${size}${filterParams(filters)}`;
  const json = await fetchJson<unknown>(url, { "User-Agent": "Mozilla/5.0" }).catch((err: unknown) => {
    throw (err as { status?: number }).status === 404 ? new NoSiteError(countryCode, langCode) : err;
  });
  return readSearchPage(json);
}

export async function getProductDetails(
  itemNo: string,
  countryCode: string,
  langCode: string
): Promise<ReturnType<typeof projectProduct>> {
  const { products, unreadable } = await searchProducts(itemNo, countryCode, langCode, 5);
  const match = products.find((p) => p.itemNo === itemNo || p.itemNoGlobal === itemNo);
  if (!match) {
    throw unreadable[0] ?? new NoItemError(itemNo, countryCode);
  }
  return projectProduct(match);
}

/** `place` is "sto/399" for one store, or "ru/us" for a country and all its stores. IKEA refuses a request that names an item twice. */
function fetchStock(place: string, itemNos: string[], timeLeft?: () => number, expand = "&expand=StoresList,Restocks,SalesLocations"): Promise<unknown> {
  const url = `${STOCK_BASE}/${place}?itemNos=${[...new Set(itemNos)].map(encodeURIComponent).join(",")}${expand}`;
  return fetchJson<unknown>(url, { "X-Client-Id": STOCK_CLIENT_ID }, timeLeft);
}

export async function getMultiItemStock(
  itemNos: string[],
  storeId: string,
  timeLeft?: () => number
): Promise<StockResponse> {
  return checkStockResponse(await fetchStock(`sto/${storeId}`, itemNos, timeLeft));
}

const ClassUnitRowSchema = z.looseObject({ classUnitKey: z.object({ classUnitCode: z.string(), classUnitType: z.string() }) });
type ClassUnitRow = z.infer<typeof ClassUnitRowSchema>;

// Only what it takes to give each store its part of the answer. checkStockResponse then checks that part.
const CountryStockSchema = z.object({
  availabilities: z.array(ClassUnitRowSchema).nullish(),
  errors: z.array(StockErrorSchema).optional(),
  salesLocations: z.array(ClassUnitRowSchema).optional(),
  timestamp: z.string(),
});

/** The rows about stores, by store ID. The others are about the country as a whole. */
function byStore(rows: ClassUnitRow[] | null | undefined): Map<string, ClassUnitRow[]> {
  const stores = new Map<string, ClassUnitRow[]>();
  for (const row of rows ?? []) {
    const { classUnitCode, classUnitType } = row.classUnitKey;
    if (classUnitType === "STO") stores.set(classUnitCode, [...(stores.get(classUnitCode) ?? []), row]);
  }
  return stores;
}

/**
 * Asks about all the stores of a country in one request, and gives for each store what the store itself would answer.
 * Leaves out a store that the country's answer does not say everything about.
 */
async function getStockInCountry(
  itemNos: string[],
  storeIds: string[],
  countryCode: CountryCode,
  timeLeft: () => number
): Promise<Map<string, StockResponse>> {
  const country = CountryStockSchema.parse(await fetchStock(`ru/${countryCode.toLowerCase()}`, itemNos, timeLeft));
  const rows = byStore(country.availabilities);
  const places = byStore(country.salesLocations);
  // An item that the whole country does not have gets one error, for the country. Each store would answer the same one.
  const notInCountry = itemNos.filter((itemNo) => country.errors?.some((e) => e.code === 404 && e.details?.itemNo === itemNo));

  const answers = new Map<string, StockResponse>();
  for (const storeId of storeIds) {
    try {
      const response = checkStockResponse({
        availabilities: rows.get(storeId) ?? [],
        errors: notInCountry.map((itemNo) => ({ code: 404, details: { classUnitCode: storeId, classUnitType: "STO", itemNo }, message: "Not found" })),
        salesLocations: places.get(storeId) ?? [],
        timestamp: country.timestamp,
      });
      const answered = new Set([...notInCountry, ...response.availabilities!.map((a) => a.itemKey.itemNo)]);
      if (itemNos.every((itemNo) => answered.has(itemNo))) answers.set(storeId, response);
    } catch {
      // The store is asked itself, and its answer says what is wrong.
    }
  }
  return answers;
}

// Without `expand`, the answer for a country has no rows about its stores.
const DeliverySchema = z
  .object({
    availabilities: z
      .array(
        z.object({
          availableForHomeDelivery: z.boolean().nullish(),
          availableForClickCollect: z.boolean().nullish(), // left out in a country without it, such as Singapore (live, 2027-01-01)
          itemKey: z.object({ itemNo: z.string() }),
        })
      )
      .nullish(),
    errors: z.array(StockErrorSchema).optional(),
  })
  .refine((r) => r.availabilities != null || r.errors !== undefined, { message: "neither availabilities nor errors is present" });

/** Here IKEA answers that no item at all is delivered (live, 2027-01-01), which says nothing about the item. */
const NO_DELIVERY_ANSWER: readonly CountryCode[] = ["IL"];

/** How a customer in the country can get each item without going round a store. null means that IKEA did not say. */
export async function getDelivery(itemNos: string[], countryCode: CountryCode) {
  const parsed = DeliverySchema.safeParse(await fetchStock(`ru/${countryCode.toLowerCase()}`, itemNos, undefined, ""));
  if (!parsed.success) throw new UpstreamShapeError("stock", parsed.error);
  const { availabilities, errors } = parsed.data;
  return itemNos.map((itemNo) => {
    const row = availabilities?.find((a) => a.itemKey.itemNo === itemNo);
    const notFound = errors?.some((e) => e.code === 404 && e.details?.itemNo === itemNo);
    return {
      itemNo,
      sold: row ? true : notFound ? false : null,
      homeDelivery: (NO_DELIVERY_ANSWER.includes(countryCode) ? null : row?.availableForHomeDelivery) ?? (notFound ? false : null),
      clickCollect: row?.availableForClickCollect ?? (notFound ? false : null),
    };
  });
}

// ── Opening hours ─────────────────────────────────────────────────────────────

const StoreListSchema = z.array(z.looseObject({ id: z.coerce.string() }));

const OpenSchema = z.object({ open: z.string(), close: z.string() }); // "10:00"

const StoreDetailsSchema = z.object({
  address: z.object({ displayAddress: z.string(), timezone: z.string() }),
  hours: z.object({
    normal: z.array(OpenSchema.extend({ day: z.string() })), // "MON". A day on which the store is always closed is left out.
    exceptions: z.array(OpenSchema.extend({ date: z.string(), reason: z.string().nullish() })), // "2026-12-31"
    closed: z.array(z.object({ date: z.string(), reason: z.string().nullish() })),
  }),
});

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_MS = 24 * 60 * 60 * 1000;

function projectHours({ address, hours }: z.infer<typeof StoreDetailsSchema>, days: number) {
  // Swedish writes a date and a time as "2027-01-01 15:04:05".
  const localTime = new Date(Date.now()).toLocaleString("sv-SE", { timeZone: address.timezone }).slice(0, 16);
  const today = Date.parse(localTime.slice(0, 10));
  return {
    address: address.displayAddress,
    timeZone: address.timezone,
    localTime,
    days: Array.from({ length: hours.normal.length > 0 ? days : 0 }, (_, i) => {
      const at = new Date(today + i * DAY_MS);
      const date = at.toISOString().slice(0, 10);
      const day = WEEKDAYS[at.getUTCDay()];
      const closed = hours.closed.find((h) => h.date === date);
      const exception = hours.exceptions.find((h) => h.date === date);
      const open = closed ? undefined : (exception ?? hours.normal.find((h) => h.day === day));
      const reason = (closed ?? exception)?.reason?.trim();
      return { date, day, open: open?.open ?? null, close: open?.close ?? null, ...(reason ? { reason } : {}) };
    }),
  };
}

/** The address and the opening hours of each store, in the order given. They are null and empty for a store that IKEA no longer lists. */
export async function getStoreHours(stores: { storeId: string; countryCode: CountryCode }[], days: number) {
  const countries = [...new Set(stores.map((s) => s.countryCode))];
  const lists = new Map(
    await Promise.all(
      countries.map(async (cc) => {
        const url = `https://www.ikea.com/${cc.toLowerCase()}/${defaultLangCode(cc)}/meta-data/informera/stores-detailed.json`;
        const list = StoreListSchema.safeParse(await fetchJson<unknown>(url, { "User-Agent": "Mozilla/5.0" }));
        if (!list.success) throw new UpstreamShapeError("store list", list.error);
        return [cc, list.data] as const;
      })
    )
  );
  return stores.map(({ storeId, countryCode }) => {
    const listed = lists.get(countryCode)!.find((s) => s.id === storeId);
    if (!listed) return { address: null, timeZone: null, localTime: null, days: [] };
    const details = StoreDetailsSchema.safeParse(listed);
    if (!details.success) throw new UpstreamShapeError("store list", details.error, [storeId]);
    return projectHours(details.data, days);
  });
}

// ── Stock at several stores ───────────────────────────────────────────────────

const STORES_AT_ONCE = 10;

/**
 * IKEA's stock answer for each store, in the order given. `wholeCountry` says that the stores are all those of one
 * country: one request then answers for most or all of them, and only the others are asked one by one.
 * A store that IKEA gives no usable answer for gets a NO_ANSWER error in its place, so that it does not cost the
 * caller the other stores. Throws when that goes for all of the first ten, and then asks for no others.
 */
export async function getStockAtStores(
  itemNos: string[],
  storeIds: string[],
  cancelled?: AbortSignal,
  wholeCountry?: CountryCode
): Promise<{ storeId: string; response: StockResponse }[]> {
  const timeLeft = startCallTime(cancelled);
  const inCountry =
    wholeCountry &&
    (await getStockInCountry(itemNos, storeIds, wholeCountry, timeLeft).catch((err: unknown) => {
      // IKEA wants fewer requests, not one for each store.
      if ((err as { status?: number }).status === 429) throw err;
    }));
  let answered = inCountry !== undefined && inCountry.size > 0;
  let failed = 0;
  let onFirstAnswer!: () => void;
  const firstAnswer = new Promise<void>((resolve) => (onFirstAnswer = resolve));
  return pMap(
    storeIds,
    async (storeId) => {
      const known = inCountry?.get(storeId);
      if (known) return { storeId, response: known };
      try {
        const response = await getMultiItemStock(itemNos, storeId, timeLeft);
        answered = true;
        onFirstAnswer();
        return { storeId, response };
      } catch (err) {
        failed++;
        if (!answered && failed === Math.min(STORES_AT_ONCE, storeIds.length)) throw err;
        // IKEA may be down. Do not ask for one more store before some store has answered.
        if (!answered) await firstAnswer;
        const error = { code: NO_ANSWER, message: failureReason(err) };
        return { storeId, response: { errors: [error], timestamp: new Date().toISOString() } };
      }
    },
    STORES_AT_ONCE
  );
}
