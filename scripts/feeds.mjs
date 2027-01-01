// Shared by the catalog scripts: where IKEA publishes each country's store list, and how to read our catalog.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Country code → the locale path of that country's ikea.com site. Add a line here when adding a country. */
export const FEEDS = { US: "us/en", CA: "ca/en", NO: "no/no", KR: "kr/ko", GB: "gb/en", IE: "ie/en", AU: "au/en", DE: "de/de", FR: "fr/fr", IT: "it/it", SE: "se/sv", ES: "es/es", NL: "nl/nl", PL: "pl/pl", DK: "dk/da", FI: "fi/fi", JP: "jp/en", CZ: "cz/cs",
  AT: "at/de", BE: "be/nl", CH: "ch/de", PT: "pt/pt", HU: "hu/hu", SK: "sk/sk", SI: "si/sl", HR: "hr/hr", RS: "rs/sr",
  RO: "ro/ro", EE: "ee/et", LV: "lv/lv", LT: "lt/lt", IN: "in/en", CN: "cn/zh", SG: "sg/en", MY: "my/en", TH: "th/th",
  PH: "ph/en", NZ: "nz/en", MX: "mx/es", CL: "cl/es", CO: "co/es", AE: "ae/en", SA: "sa/en", KW: "kw/en", QA: "qa/en",
  BH: "bh/en", OM: "om/en", JO: "jo/en", EG: "eg/en", MA: "ma/fr", IL: "il/he",
};

/** The store records in src/data/stores.ts, as { storeId, countryCode }. */
export function readCatalog() {
  const records = [...readFileSync(join(root, "src/data/stores.ts"), "utf8").matchAll(/\{ storeId: "(\d+)"[^}]*?countryCode: "(\w+)" \}/g)].map(
    (m) => ({ storeId: m[1], countryCode: m[2] })
  );
  if (records.length === 0) throw new Error("no store records found in src/data/stores.ts");
  return records;
}

/**
 * The catalog record for one location in IKEA's store list. US and CA records carry the city and the state or
 * province. Elsewhere the label follows IKEA's own store name: "IKEA Seoul - Goyang" gives city "Seoul" and
 * name "Goyang", "IKEA Brisbane, North Lakes" gives city "Brisbane" and name "North Lakes", and a name with
 * neither separator gives the city only.
 */
export function catalogRecord(countryCode, store) {
  const storeId = String(store.id);
  if (countryCode === "US" || countryCode === "CA") {
    const region = (store.address?.stateProvinceCode ?? "").replace(/^(US|CA)/, "").trim();
    return { storeId, city: store.address?.city ?? "", ...(region && { region }), countryCode };
  }
  const plain = String(store.name).replace(/^IKEA /i, "");
  const separator = plain.includes(" - ") ? " - " : ", ";
  const [city, ...rest] = plain.split(separator);
  const name = rest.join(separator);
  return { storeId, ...(name && { name }), city, countryCode };
}

/** A catalog record as the line to paste into src/data/stores.ts. */
export function recordLine(record) {
  return `{ ${Object.entries(record).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(", ")} },`;
}

/** IKEA's public store list for one country: every location, including ones without stock. */
export async function fetchFeed(countryCode) {
  const url = `https://www.ikea.com/${FEEDS[countryCode]}/meta-data/informera/stores-detailed.json`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}
