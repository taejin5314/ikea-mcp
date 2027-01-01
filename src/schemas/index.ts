import { z } from "zod";
import { COUNTRY_CODES, DEFAULT_LANG_TEXT, defaultLangCode } from "../data/countries.js";
import { storeCountry } from "../data/stores.js";

// ── normalizeItemNo ───────────────────────────────────────────────────────────

/**
 * Strips non-digit characters, then left-pads to 8 digits when the result is
 * 6 or 7 digits long. 8- and 9-digit results are kept as-is. All other lengths
 * are left unchanged and will be rejected by the downstream Zod regex.
 *
 * Exported so it can be unit-tested independently.
 */
export function normalizeItemNo(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  return digits.length === 6 || digits.length === 7
    ? digits.padStart(8, "0")
    : digits;
}

// Zod schema for a single IKEA item number.
// Accepts dotted ("005.221.32"), hyphenated ("5-221-32"), and plain ("522132") inputs.
// Rejects empty strings, <6-digit results, and >9-digit results.
// The tool list says the limit in words, not in a pattern. A pattern has to allow anything between the digits, a quotation
// mark too, and a client that turns it into a grammar (llama.cpp) then lets the model write past the end of the argument.
const ItemNo = z
  .string()
  .transform(normalizeItemNo)
  .pipe(
    z
      .string()
      .regex(
        /^\d{8,9}$/,
        "must be an item number of 6 to 9 digits, such as 20522046. search_products gives them"
      )
  )
  .describe("Item number from search_products: 6 to 9 digits, such as 20522046 or 205.220.46.");

// The IDs that list_stores gives, as strings. IKEA's stock API refuses anything but 2 to 5 characters.
// [0-9], not \d: llama.cpp before build b10533 (August 2026) cannot read \d in a pattern, and can refuse the whole chat request.
const StoreId = z
  .string()
  .trim()
  .regex(/^[0-9]{2,5}$/, "must be a store ID in digits, such as 026. list_stores and find_nearby_stores give them")
  .describe("Store ID from list_stores or find_nearby_stores, such as 026.");

// For the tools that have to know the country of the store.
const CatalogStoreId = StoreId.refine((id) => storeCountry(id) !== undefined, {
  error: (issue) => `${issue.input} is not one of the stores that list_stores and find_nearby_stores give`,
});

// ── countryCode helpers ───────────────────────────────────────────────────────

const toUpper = (v: unknown): unknown =>
  typeof v === "string" ? v.toUpperCase() : v;

// Free-form 2-letter ISO country code normalised to uppercase.
// Used by search and product-detail tools that accept any country code.
// The tool list shows the pattern, so it must also fit "us": the change to uppercase comes after it.
const marketCode = (purpose: string) =>
  z
    .string()
    .regex(/^[A-Za-z]{2}$/, "must be two letters, such as US")
    .toUpperCase()
    .default("US")
    .describe(`Two-letter country code of the IKEA market to ${purpose}, e.g. ${COUNTRY_CODES.join(", ")}.`);

// Uppercase-normalised enum restricted to the countries in the store catalog.
// Accepts any case ("kr") and normalises to uppercase ("KR").
const CountryCodeEnum = z.preprocess(
  toUpper,
  z.enum(COUNTRY_CODES, { error: (issue) => (issue.input === undefined ? "Required" : undefined) })
);

// Two-letter language code for the search API. Optional on input; filled from the
// country's default (see defaultLangCode) when omitted.
const LangCode = z
  .string()
  .regex(/^[A-Za-z]{2}$/, "must be two letters, such as en")
  .describe("Two-letter language code. Defaults to the country's language: " + DEFAULT_LANG_TEXT + ".");

/** The orders a search can have, besides the best matches first. */
export const SEARCH_ORDERS = ["lowestPrice", "highestPrice", "newest", "popular"] as const;

// ── Input schemas ─────────────────────────────────────────────────────────────

export const SearchProductsInput = z
  .object({
    query: z.string().min(1).describe("Words that name the product, such as BILLY bookcase white. Leave out a price and a store: they hide products that fit. There are arguments for them."),
    countryCode: marketCode("search"),
    langCode: LangCode.optional(),
    size: z.number().int().min(1).max(50).default(10).describe("How many products to return. To compare prices, ask for more."),
    storeId: CatalogStoreId.optional().describe("Only products that this store has in stock. It has to be a store of countryCode."),
    minPrice: z.number().min(0).optional().describe("Leave out cheaper products. In the currency of the country."),
    maxPrice: z.number().positive().optional().describe("Leave out more expensive products. In the currency of the country."),
    sortBy: z
      .enum(SEARCH_ORDERS)
      .optional()
      .describe("Without it, the best matches come first. lowestPrice starts with parts and accessories, such as the legs of a desk: set minPrice too."),
  })
  .superRefine((d, ctx) => {
    const country = d.storeId && storeCountry(d.storeId);
    if (country && country !== d.countryCode) {
      ctx.addIssue({ code: "custom", path: ["storeId"], message: `store ${d.storeId} is in ${country}: pass that as countryCode` });
    }
  })
  .refine((d) => d.minPrice === undefined || d.maxPrice === undefined || d.minPrice <= d.maxPrice, { message: "is less than minPrice", path: ["maxPrice"] })
  .transform((d) => ({ ...d, langCode: d.langCode ?? defaultLangCode(d.countryCode) }));

export const GetStoreHoursInput = z.object({
  storeIds: z.array(CatalogStoreId).min(1).max(10).describe("The stores to look up."),
  days: z.number().int().min(1).max(31).default(7).describe("How many days, with today as the first."),
});

export const CheckStoreStockInput = z.object({
  itemNo: ItemNo,
  storeId: StoreId,
});

export const CompareStoreStockInput = z
  .object({
    itemNo: ItemNo,
    storeIds: z.array(StoreId).min(2).max(10).optional().describe("Compare exactly these stores. One of storeIds or countryCode is required."),
    countryCode: CountryCodeEnum.optional().describe("Compare every store in this country. One of storeIds or countryCode is required."),
    sortBy: z.enum(["quantity", "storeId"]).optional().describe("quantity puts the highest first. Without it, storeIds keep their order."),
  })
  .refine(
    (d) => d.storeIds !== undefined || d.countryCode !== undefined,
    { message: "provide storeIds or countryCode" }
  );

export const ListStoresInput = z.object({
  countryCode: CountryCodeEnum.optional().describe("Only list the stores in this country."),
});

const Latitude = z.number().min(-90).max(90).describe("Latitude in decimal degrees, e.g. 43.65 for Toronto.");
const Longitude = z.number().min(-180).max(180).describe("Longitude in decimal degrees, e.g. -79.38 for Toronto.");
const MaxDistanceKm = z.number().positive().optional().describe("Leave out stores farther than this.");

// A point on the map: the user's city or address, in decimal degrees.
const Near = z.object({ latitude: Latitude, longitude: Longitude });

const ONE_PLACE = "One of near, countryCode or storeIds is required.";

/** The fields that say where a ranking tool looks. */
const placeFields = {
  storeIds: z.array(StoreId).min(1).max(100).optional().describe(`Search exactly these stores. ${ONE_PLACE}`),
  countryCode: CountryCodeEnum.optional().describe(
    `Search every store in this country, or with near, only its stores. ${ONE_PLACE}`
  ),
  near: Near.optional().describe(
    `Search only the stores closest to this point (the user's city or address). Use this instead of countryCode when you know where the user is. Near a border, pass countryCode too: item numbers differ by country. ${ONE_PLACE}`
  ),
  nearestStores: z.number().int().min(1).max(20).default(5).describe("With near: how many of the closest stores to search."),
  maxDistanceKm: MaxDistanceKm,
};

const BestStores = z.number().int().min(1).max(50).default(3).describe("How many stores to return, the best first.");

const MAX_DISTANCE_NEEDS_NEAR = "maxDistanceKm needs near";

// A distance limit only means something for a `near` search; explicit `storeIds` are searched as given, so the limit is ignored there.
function maxDistanceHasPlace(d: { maxDistanceKm?: number; near?: unknown; storeIds?: unknown }): boolean {
  return d.maxDistanceKm === undefined || d.near !== undefined || d.storeIds !== undefined;
}

type PlaceFields = { storeIds?: string[]; near?: z.infer<typeof Near>; countryCode?: z.infer<typeof CountryCodeEnum> };

/** Where a ranking tool looks: storeIds, else near, else countryCode. Its schema rejects a call with none of them. */
export type Place = PlaceFields &
  (
    | { storeIds: string[] }
    | { storeIds?: undefined; near: z.infer<typeof Near> }
    | { storeIds?: undefined; near?: undefined; countryCode: z.infer<typeof CountryCodeEnum> }
  );

const NO_PLACE =
  "Say where to look: pass near (a latitude and longitude), countryCode or storeIds. Item numbers differ by country, so a search of every store is not supported";

function hasPlace<T extends PlaceFields>(d: T): d is T & Place {
  return d.storeIds !== undefined || d.near !== undefined || d.countryCode !== undefined;
}

export const FindNearbyStoresInput = z.object({
  latitude: Latitude,
  longitude: Longitude,
  countryCode: CountryCodeEnum.optional().describe("Only return stores in this country."),
  maxResults: z.number().int().min(1).max(20).default(5).describe("How many stores to return."),
  maxDistanceKm: MaxDistanceKm,
});

export const FindBestStoreInput = z
  .object({
    itemNo: ItemNo,
    minQuantity: z.number().int().min(1).optional().describe("Leave out stores that have fewer than this."),
    ...placeFields,
    maxResults: BestStores,
  })
  .refine(maxDistanceHasPlace, { message: MAX_DISTANCE_NEEDS_NEAR, path: ["maxDistanceKm"] })
  .refine(hasPlace, { message: NO_PLACE });

export const GetProductDetailsInput = z
  .object({
    itemNo: ItemNo,
    countryCode: marketCode("price and localise the product in"),
    langCode: LangCode.optional(),
  })
  .transform((d) => ({ ...d, langCode: d.langCode ?? defaultLangCode(d.countryCode) }));

export const CheckMultiItemStockInput = z.object({
  storeId: StoreId,
  itemNos: z.array(ItemNo).min(1).max(20).describe("The items to look up."),
});

export const CheckDeliveryInput = z.object({
  itemNos: z.array(ItemNo).min(1).max(20).describe("The items to look up. Use item numbers from a search in this country."),
  countryCode: CountryCodeEnum.describe("The country to deliver in."),
});

const CartItems = z
  .array(
    z.object({
      itemNo: ItemNo,
      quantity: z.number().int().min(1).max(99).default(1).describe("How many the customer wants."),
    })
  )
  .min(1)
  .max(20)
  // An item that is on the list twice is one item, of which the customer wants both quantities.
  .transform((items) => {
    const wanted = new Map<string, number>();
    for (const { itemNo, quantity } of items) wanted.set(itemNo, (wanted.get(itemNo) ?? 0) + quantity);
    return [...wanted].map(([itemNo, quantity]) => ({ itemNo, quantity }));
  })
  .describe("The shopping list.");

export const CheckCartAvailabilityInput = z.object({
  storeId: StoreId,
  items: CartItems,
});

export const FindBestStoreForCartInput = z
  .object({
    items: CartItems,
    ...placeFields,
    maxResults: BestStores,
  })
  .refine(maxDistanceHasPlace, { message: MAX_DISTANCE_NEEDS_NEAR, path: ["maxDistanceKm"] })
  .refine(hasPlace, { message: NO_PLACE });

export type ListStoresInputType = z.infer<typeof ListStoresInput>;
export type SearchProductsInputType = z.infer<typeof SearchProductsInput>;
export type GetStoreHoursInputType = z.infer<typeof GetStoreHoursInput>;
export type CheckStoreStockInputType = z.infer<typeof CheckStoreStockInput>;
export type CompareStoreStockInputType = z.infer<typeof CompareStoreStockInput>;
export type FindBestStoreInputType = z.infer<typeof FindBestStoreInput>;
export type GetProductDetailsInputType = z.infer<typeof GetProductDetailsInput>;
export type CheckMultiItemStockInputType = z.infer<typeof CheckMultiItemStockInput>;
export type CheckDeliveryInputType = z.infer<typeof CheckDeliveryInput>;
export type CheckCartAvailabilityInputType = z.infer<typeof CheckCartAvailabilityInput>;
export type FindBestStoreForCartInputType = z.infer<typeof FindBestStoreForCartInput>;
