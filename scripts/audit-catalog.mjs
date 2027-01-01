// Compares src/data/stores.ts with IKEA's public store lists and reports drift.
// Usage: node scripts/audit-catalog.mjs           (exits 1 when the catalog is out of date)
//        node scripts/audit-catalog.mjs --probe   (also asks the stock API about each missing store; needs npm run build)
//
// A location belongs in the catalog when IKEA lists it as a store or small store that sells cash-and-carry and the
// stock API answers a quantity there. Plan-and-order points carry no stock and are left out. The catalog is edited
// by hand, because a store's label is part of the tools' output; this script prints the record to paste.
import { FEEDS, catalogRecord, fetchFeed, readCatalog, recordLine } from "./feeds.mjs";

/** Listed by IKEA as selling cash-and-carry, but left out on purpose. storeId → reason. */
const EXCLUDED = {
  1182: "Wenzhou, CN, opened 2026-12-31: the stock API has none of the items asked for (probed 2027-01-01)",
  1183: "Beijing Wukesong, CN, opened 2026-12-31: quantity 0 or none for each of 100 items (probed 2027-01-01)",
  761: "Tabuk, SA: no quantity for any item asked for (probed 2027-01-01)",
  765: "Al Hafuf, SA: no quantity for any item asked for (probed 2027-01-01)",
  781: "Phuket, TH: the stock API has none of the items asked for (probed 2027-01-01)",
  782: "Al Khobar, SA: no quantity for any item asked for (probed 2027-01-01)",
};

/** Searched in each country to find items to probe with: a bookcase, and two small items a small-format store sells. */
const PROBE_QUERIES = ["BILLY", "FRAKTA", "POKAL"];

const ikea = process.argv.includes("--probe")
  ? await import("../dist/services/ikea.js").catch((error) => {
      if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
      console.error("--probe uses the built server: run npm run build first.");
      process.exit(1);
    })
  : undefined;
const today = new Date().toISOString().slice(0, 10);

/** The item number of the first search result for each probe query in one country. */
async function probeItems(countryCode) {
  const [country, lang] = FEEDS[countryCode].split("/");
  const itemNos = [];
  for (const query of PROBE_QUERIES) {
    const [product] = (await ikea.searchProducts(query, country, lang, 1)).products;
    if (product) itemNos.push(product.itemNo);
  }
  return itemNos;
}

/** One stock request for a store: what each item answered, and the line to paste when none answers a quantity. */
async function probeStore(store, itemNos) {
  let answer;
  try {
    const rows = ikea.projectMultiItemStock(await ikea.getMultiItemStock(itemNos, String(store.id)), itemNos);
    answer = rows.map((r) => `${r.itemNo} ${r.quantity ?? "no quantity"}`).join(", ");
    if (rows.some((r) => typeof r.quantity === "number")) return `        probe: answers (${answer}), add it`;
  } catch (error) {
    answer = error instanceof Error ? error.message : String(error);
  }
  return `        probe: no quantity (${answer}), leave it out with this EXCLUDED line\n` +
    `        "${store.id}": "${store.name}: the stock API answers no quantity for ${itemNos.join(", ")} (probed ${today})",`;
}

const catalog = readCatalog();
const problems = [];

for (const countryCode of Object.keys(FEEDS)) {
  const feed = await fetchFeed(countryCode);
  const feedIds = new Set(feed.map((s) => String(s.id)));
  const mine = new Set(catalog.filter((s) => s.countryCode === countryCode).map((s) => s.storeId));
  let itemNos;

  for (const store of feed) {
    const id = String(store.id);
    const sellsStock = ["STORE", "SMALL"].includes(store.buClassification?.code) && store.cashAndCarry === true && !store.hideStore;
    if (!sellsStock || mine.has(id) || EXCLUDED[id]) continue;
    let problem = `MISSING ${countryCode} ${id}: ${store.name} (${store.address?.city ?? "?"})\n        ${recordLine(catalogRecord(countryCode, store))}`;
    if (ikea) {
      itemNos ??= await probeItems(countryCode);
      problem += "\n" + (await probeStore(store, itemNos));
    }
    problems.push(problem);
  }
  for (const id of mine) {
    if (!feedIds.has(id)) problems.push(`STALE   ${countryCode} ${id}: in the catalog but no longer in IKEA's store list`);
  }
  console.log(`${countryCode}: IKEA lists ${feed.length} locations, the catalog has ${mine.size}`);
}

if (problems.length) {
  console.log(`\nThe catalog is out of date (${problems.length}):\n` + problems.join("\n"));
  if (!ikea) console.log("\nRun it with --probe after npm run build to ask the stock API about each missing store.");
  console.log("Then run scripts/update-store-coordinates.mjs.");
  process.exit(1);
}
console.log("\nThe catalog matches IKEA's store lists.");
