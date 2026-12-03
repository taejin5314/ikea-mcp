import type { CountryCode } from "./countries.js";

// US store IDs confirmed from ikea.com/us/en/stores/<slug>/ pages (store_id= survey param).
// CA store IDs confirmed from ikea.com/ca/en/stores/<slug>/ pages (storeNo= embedded JSON).
// NO store IDs confirmed from ikea.com/no/no/stores/<slug>/ pages ("id":"NNN" next to
//   "buClassification" in the embedded JSON), all probed against the stock API 2026-09-15.
// IDs match the sto/{storeId} path used by the IKEA stock API.
// 4-digit IDs are newer-format and small-format stores — confirmed working with stock API.
// Small-format stores added 2026-11-11 from IKEA's public store lists (buClassification SMALL with
//   cash-and-carry), each probed against the stock API with item 20522046 and returning a quantity:
//   US 658, 1013, 1100, 1130, 1132, 1232, 1253, 1284, 1309; CA 1340.
// 1244 (Sarasota, FL) added 2026-12-03 from IKEA's US store list, probed the same way: quantity 31.
// 508 (Memphis, TN) removed 2026-11-11: the stock API answers 422 "The store is currently inactive"
//   and IKEA's store list no longer has it.
// 698 (CA — unknown city) returns 422 from stock API — excluded.
// scripts/audit-catalog.mjs compares this file with IKEA's store lists; a scheduled workflow runs it weekly.
// 659 (Toronto Downtown) returns 200 but null quantity — included conservatively.
// NO non-stock locations (no cash-and-carry range, returned by /ru/no but excluded here):
//   722 IKEA på Karl Johan (Oslo, plan & order point),
//   1213 Ski, 1214 Haugesund, 1215 Ålesund, 1216 Porsgrunn (plan & order points),
//   1217 and 1218 (unknown, no ikea.com page found).
// Plan-and-order points (for example 680 Arcadia) carry no stock and are left out.
// KR stores added 2026-12-03 from IKEA's Korean store list with `node scripts/audit-catalog.mjs --probe`, one stock
//   request per store for 00522047 (BILLY), 90161989 (FRAKTA) and 60623185 (POKAL): all six answered a quantity
//   (1358, a small store, for FRAKTA and POKAL only).
// 1352 (Østfold, NO, a small store) added 2026-12-03: left out 2026-11-11 as answering no stock, but
//   `node scripts/audit-catalog.mjs --probe` got a quantity for FRAKTA (637) and POKAL (292), none for BILLY.
// GB, IE and AU stores added 2026-12-03 from IKEA's store lists with `node scripts/audit-catalog.mjs --probe`, one
//   stock request per store for BILLY, FRAKTA and POKAL (GB and IE 00263850, 20611108, 10270478; AU 10616564,
//   00611114, 60623185): every store that sells cash-and-carry answered a quantity for at least one.
// TODO: 448, 612, 634, 652, 661, 663, 692, 693 — valid API IDs, city/country unknown.

export interface StoreRecord {
  storeId: string;
  /** Store name when it differs from the city (outside US and CA: the part of IKEA's store name after " - "). */
  name?: string;
  city: string;
  /** State or province code (US, CA). */
  region?: string;
  countryCode: CountryCode;
}

export const STORES: readonly StoreRecord[] = [
  // ── United States ────────────────────────────────────────────────────────────
  { storeId: "026", city: "Canton", region: "MI", countryCode: "US" },
  { storeId: "027", city: "Round Rock", region: "TX", countryCode: "US" },
  { storeId: "028", city: "Portland", region: "OR", countryCode: "US" },
  { storeId: "042", city: "Tampa", region: "FL", countryCode: "US" },
  { storeId: "064", city: "Centennial", region: "CO", countryCode: "US" },
  { storeId: "067", city: "Charlotte", region: "NC", countryCode: "US" },
  { storeId: "103", city: "Draper", region: "UT", countryCode: "US" },
  { storeId: "145", city: "Orlando", region: "FL", countryCode: "US" },
  { storeId: "152", city: "Baltimore", region: "MD", countryCode: "US" },
  { storeId: "153", city: "Pittsburgh", region: "PA", countryCode: "US" },
  { storeId: "154", city: "Elizabeth", region: "NJ", countryCode: "US" },
  { storeId: "156", city: "Long Island", region: "NY", countryCode: "US" },
  { storeId: "157", city: "West Sacramento", region: "CA", countryCode: "US" },
  { storeId: "158", city: "Stoughton", region: "MA", countryCode: "US" },
  { storeId: "162", city: "Carson", region: "CA", countryCode: "US" },
  { storeId: "165", city: "Emeryville", region: "CA", countryCode: "US" },
  { storeId: "166", city: "San Diego", region: "CA", countryCode: "US" },
  { storeId: "167", city: "Costa Mesa", region: "CA", countryCode: "US" },
  { storeId: "168", city: "Woodbridge", region: "VA", countryCode: "US" },
  { storeId: "170", city: "Bolingbrook", region: "IL", countryCode: "US" },
  { storeId: "175", city: "West Chester", region: "OH", countryCode: "US" },
  { storeId: "183", city: "Frisco", region: "TX", countryCode: "US" },
  { storeId: "207", city: "Sunrise", region: "FL", countryCode: "US" },
  { storeId: "209", city: "Tempe", region: "AZ", countryCode: "US" },
  { storeId: "210", city: "Schaumburg", region: "IL", countryCode: "US" },
  { storeId: "211", city: "Conshohocken", region: "PA", countryCode: "US" },
  { storeId: "212", city: "Minneapolis", region: "MN", countryCode: "US" },
  { storeId: "213", city: "New Haven", region: "CT", countryCode: "US" },
  { storeId: "215", city: "South Philadelphia", region: "PA", countryCode: "US" },
  { storeId: "257", city: "Atlanta", region: "GA", countryCode: "US" },
  { storeId: "327", city: "Miami", region: "FL", countryCode: "US" },
  { storeId: "347", city: "East Palo Alto", region: "CA", countryCode: "US" },
  { storeId: "374", city: "Merriam", region: "KS", countryCode: "US" },
  { storeId: "379", city: "Houston", region: "TX", countryCode: "US" },
  { storeId: "399", city: "Burbank", region: "CA", countryCode: "US" },
  { storeId: "409", city: "Paramus", region: "NJ", countryCode: "US" },
  { storeId: "410", city: "St. Louis", region: "MO", countryCode: "US" },
  { storeId: "411", city: "College Park", region: "MD", countryCode: "US" },
  { storeId: "413", city: "Covina", region: "CA", countryCode: "US" },
  { storeId: "462", city: "Las Vegas", region: "NV", countryCode: "US" },
  { storeId: "488", city: "Renton", region: "WA", countryCode: "US" },
  { storeId: "511", city: "Columbus", region: "OH", countryCode: "US" },
  { storeId: "535", city: "Grand Prairie", region: "TX", countryCode: "US" },
  { storeId: "536", city: "Fishers", region: "IN", countryCode: "US" },
  { storeId: "537", city: "Jacksonville", region: "FL", countryCode: "US" },
  { storeId: "560", city: "Oak Creek", region: "WI", countryCode: "US" },
  { storeId: "569", city: "Norfolk", region: "VA", countryCode: "US" },
  { storeId: "570", city: "Live Oak", region: "TX", countryCode: "US" },
  { storeId: "658", city: "San Francisco", region: "CA", countryCode: "US" },
  { storeId: "921", city: "Brooklyn", region: "NY", countryCode: "US" },
  { storeId: "1013", city: "Rockwall", region: "TX", countryCode: "US" },
  { storeId: "1099", city: "University Park", region: "TX", countryCode: "US" },
  { storeId: "1100", city: "Pharr", region: "TX", countryCode: "US" },
  { storeId: "1129", city: "Syracuse", region: "NY", countryCode: "US" },
  { storeId: "1130", city: "Chantilly", region: "VA", countryCode: "US" },
  { storeId: "1132", city: "Scottsdale", region: "AZ", countryCode: "US" },
  { storeId: "1232", city: "Huntsville", region: "AL", countryCode: "US" },
  { storeId: "1244", city: "Sarasota", region: "FL", countryCode: "US" },
  { storeId: "1253", city: "Webster", region: "TX", countryCode: "US" },
  { storeId: "1284", city: "Culver City", region: "CA", countryCode: "US" },
  { storeId: "1309", city: "Tulsa", region: "OK", countryCode: "US" },
  // ── Canada ───────────────────────────────────────────────────────────────────
  // All probed against stock API with item 20522046 — all return 200.
  { storeId: "003", city: "Richmond", region: "BC", countryCode: "CA" },
  { storeId: "004", city: "Ottawa", region: "ON", countryCode: "CA" },
  { storeId: "039", city: "Montreal", region: "QC", countryCode: "CA" },
  { storeId: "040", city: "Burlington", region: "ON", countryCode: "CA" },
  { storeId: "149", city: "North York", region: "ON", countryCode: "CA" },
  { storeId: "216", city: "Calgary", region: "AB", countryCode: "CA" },
  { storeId: "249", city: "Winnipeg", region: "MB", countryCode: "CA" },
  { storeId: "256", city: "Etobicoke", region: "ON", countryCode: "CA" },
  { storeId: "313", city: "Coquitlam", region: "BC", countryCode: "CA" },
  { storeId: "349", city: "Edmonton", region: "AB", countryCode: "CA" },
  { storeId: "372", city: "Vaughan", region: "ON", countryCode: "CA" },
  { storeId: "414", city: "Boucherville", region: "QC", countryCode: "CA" },
  { storeId: "529", city: "Halifax", region: "NS", countryCode: "CA" },
  { storeId: "559", city: "Quebec City", region: "QC", countryCode: "CA" },
  { storeId: "659", city: "Toronto Downtown", region: "ON", countryCode: "CA" },
  { storeId: "1340", city: "London", region: "ON", countryCode: "CA" },
  // ── Norway ───────────────────────────────────────────────────────────────────
  // The full-size stores were probed against the stock API with item 00263850 and all return a cash-and-carry
  // quantity; 1352, a small store, answers for small items only. City is the metropolitan area the store is known by.
  { storeId: "007", name: "Sørlandet", city: "Kristiansand", countryCode: "NO" },
  { storeId: "091", name: "Slependen", city: "Asker", countryCode: "NO" },
  { storeId: "095", name: "Furuset", city: "Oslo", countryCode: "NO" },
  { storeId: "126", name: "Forus", city: "Stavanger", countryCode: "NO" },
  { storeId: "371", name: "Leangen", city: "Trondheim", countryCode: "NO" },
  { storeId: "390", name: "Ringsaker", city: "Hamar", countryCode: "NO" },
  { storeId: "441", name: "Åsane", city: "Bergen", countryCode: "NO" },
  { storeId: "1352", name: "Østfoldhallene", city: "Østfold", countryCode: "NO" },
  // ── South Korea ──────────────────────────────────────────────────────────────
  // Labels follow IKEA's store name: "IKEA Seoul - Goyang" is name "Goyang", city "Seoul".
  { storeId: "373", name: "Gwangmyeong", city: "Seoul", countryCode: "KR" },
  { storeId: "522", name: "Goyang", city: "Seoul", countryCode: "KR" },
  { storeId: "582", name: "Giheung", city: "Seoul", countryCode: "KR" },
  { storeId: "602", name: "Dongbusan", city: "Busan", countryCode: "KR" },
  { storeId: "726", name: "Gangdong", city: "Seoul", countryCode: "KR" },
  { storeId: "1358", name: "Hyundai Premium", city: "Daejeon", countryCode: "KR" },
  // ── United Kingdom ───────────────────────────────────────────────────────────
  { storeId: "113", city: "Belfast", countryCode: "GB" },
  { storeId: "125", city: "Southampton", countryCode: "GB" },
  { storeId: "140", city: "Warrington", countryCode: "GB" },
  { storeId: "141", name: "Wembley", city: "London", countryCode: "GB" },
  { storeId: "142", name: "Wednesbury", city: "Birmingham", countryCode: "GB" },
  { storeId: "143", name: "Gateshead", city: "Newcastle", countryCode: "GB" },
  { storeId: "144", name: "Croydon", city: "London", countryCode: "GB" },
  { storeId: "185", city: "Milton Keynes", countryCode: "GB" },
  { storeId: "186", city: "Manchester", countryCode: "GB" },
  { storeId: "261", city: "Leeds", countryCode: "GB" },
  { storeId: "262", city: "Lakeside", countryCode: "GB" },
  { storeId: "263", city: "Nottingham", countryCode: "GB" },
  { storeId: "264", city: "Bristol", countryCode: "GB" },
  { storeId: "265", name: "Straiton", city: "Edinburgh", countryCode: "GB" },
  { storeId: "266", name: "Braehead", city: "Glasgow", countryCode: "GB" },
  { storeId: "267", city: "Cardiff", countryCode: "GB" },
  { storeId: "461", city: "Reading", countryCode: "GB" },
  { storeId: "519", city: "Sheffield", countryCode: "GB" },
  { storeId: "548", city: "Exeter", countryCode: "GB" },
  { storeId: "567", city: "Greenwich", countryCode: "GB" },
  { storeId: "642", name: "Hammersmith", city: "London", countryCode: "GB" },
  { storeId: "702", name: "Oxford Street", city: "London", countryCode: "GB" },
  { storeId: "1010", name: "Churchill Sq", city: "Brighton", countryCode: "GB" },
  { storeId: "1201", name: "Harlow Retail Park", city: "Harlow", countryCode: "GB" },
  { storeId: "1202", name: "Greyhound Retail Park", city: "Chester", countryCode: "GB" },
  { storeId: "1203", name: "Hall Road Retail Park", city: "Norwich", countryCode: "GB" },
  // ── Ireland ──────────────────────────────────────────────────────────────────
  { storeId: "038", name: "Ballymun", city: "Dublin", countryCode: "IE" },
  { storeId: "1168", name: "The Park, Carrickmines", city: "Dublin", countryCode: "IE" },
  // ── Australia ────────────────────────────────────────────────────────────────
  { storeId: "006", name: "Springvale", city: "Melbourne", countryCode: "AU" },
  { storeId: "377", name: "Marsden Park", city: "Sydney", countryCode: "AU" },
  { storeId: "384", name: "Richmond", city: "Melbourne", countryCode: "AU" },
  { storeId: "385", name: "Rhodes", city: "Sydney", countryCode: "AU" },
  { storeId: "446", city: "Tempe", countryCode: "AU" },
  { storeId: "451", city: "Canberra", countryCode: "AU" },
  { storeId: "460", name: "North Lakes", city: "Brisbane", countryCode: "AU" },
  { storeId: "556", city: "Perth", countryCode: "AU" },
  { storeId: "557", city: "Adelaide", countryCode: "AU" },
  { storeId: "919", name: "Logan", city: "Brisbane", countryCode: "AU" },
];

/**
 * Display label: "<id> (<name>, <city>, <region>, <country>)" with absent parts omitted.
 * US labels historically carry no country suffix; that quirk is preserved so existing
 * labels stay byte-identical ("026 (Canton, MI)", "003 (Richmond, BC, CA)", "095 (Furuset, Oslo, NO)").
 */
export function storeLabelFor(store: StoreRecord): string {
  const parts = [
    store.name,
    store.city,
    store.region,
    store.countryCode === "US" ? undefined : store.countryCode,
  ].filter((p): p is string => typeof p === "string" && p.length > 0);
  return `${store.storeId} (${parts.join(", ")})`;
}

const BY_ID: ReadonlyMap<string, StoreRecord> = new Map(STORES.map((s) => [s.storeId, s]));

/** storeId → label. Kept for backward compatibility; prefer storeLabel() / STORES. */
export const STORE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  STORES.map((s) => [s.storeId, storeLabelFor(s)])
);

export function storeLabel(storeId: string): string | undefined {
  const store = BY_ID.get(storeId);
  return store ? storeLabelFor(store) : undefined;
}

export function storeCountry(storeId: string): CountryCode | undefined {
  return BY_ID.get(storeId)?.countryCode;
}

/** All catalog store IDs in declaration order (by country, in COUNTRY_CODES order). */
export function allStoreIds(): string[] {
  return STORES.map((s) => s.storeId);
}

export function storeIdsByCountry(countryCode: CountryCode): string[] {
  return STORES.filter((s) => s.countryCode === countryCode).map((s) => s.storeId);
}
