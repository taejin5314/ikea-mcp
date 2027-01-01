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
// DE, FR, IT, SE, ES, NL, PL, DK, FI and JP stores (212) added 2026-12-03 from IKEA's store lists (Japan's from jp/en,
//   for English names) with `node scripts/audit-catalog.mjs --probe`, one stock request per store for the first
//   BILLY, FRAKTA and POKAL result in each country: every store that sells cash-and-carry answered a quantity for at
//   least one. 1319, 1330, 1337, 669, 1015, 1224, 1322, 1348, 1176 and 1324 answered for the small items only.
// 1346 (Sant Pere de Ribes, ES, opened 2026-12-15) added 2026-12-22 with `node scripts/audit-catalog.mjs --probe`: 744 for
//   FRAKTA 20611108. IKEA's list calls it "Parc d Oci - RELOCATION"; the label has the name in its address.
// CZ stores added 2026-12-29 from IKEA's Czech store list with `node scripts/audit-catalog.mjs --probe`, one stock
//   request per store for 00263850 (BILLY), 20611108 (FRAKTA) and 10270478 (POKAL): all four answered a quantity
//   for each item.
// The 134 stores from Austria to Israel added 2027-01-01 from IKEA's store lists, one stock request per store for the
//   first BILLY, FRAKTA and POKAL result in each country: every one answered a quantity for at least one. Where IKEA's
//   list has the name of a company, or a name in Chinese, the label has the name on the store's page or in its address.
//   Six more are in EXCLUDED in scripts/audit-catalog.mjs: no stock.
// TODO: 634, 663 — valid API IDs, city/country unknown.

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
  // ── Germany ──────────────────────────────────────────────────────────────────
  { storeId: "063", name: "Eching", city: "München", countryCode: "DE" },
  { storeId: "066", city: "Augsburg", countryCode: "DE" },
  { storeId: "069", city: "Oldenburg", countryCode: "DE" },
  { storeId: "075", name: "Walldorf", city: "Heidelberg", countryCode: "DE" },
  { storeId: "092", city: "Rostock", countryCode: "DE" },
  { storeId: "102", name: "Butzweilerhof", city: "Köln", countryCode: "DE" },
  { storeId: "117", city: "Braunschweig", countryCode: "DE" },
  { storeId: "118", city: "Chemnitz", countryCode: "DE" },
  { storeId: "119", name: "Brackwede", city: "Bielefeld", countryCode: "DE" },
  { storeId: "124", city: "Würzburg", countryCode: "DE" },
  { storeId: "129", name: "Waltersdorf", city: "Berlin", countryCode: "DE" },
  { storeId: "139", name: "Günthersdorf", city: "Leipzig", countryCode: "DE" },
  { storeId: "146", name: "Schnelsen", city: "Hamburg", countryCode: "DE" },
  { storeId: "147", name: "Godorf", city: "Köln", countryCode: "DE" },
  { storeId: "148", city: "Essen", countryCode: "DE" },
  { storeId: "174", city: "Kassel", countryCode: "DE" },
  { storeId: "184", city: "Osnabrück", countryCode: "DE" },
  { storeId: "187", name: "Messe", city: "Hannover", countryCode: "DE" },
  { storeId: "221", city: "Dresden", countryCode: "DE" },
  { storeId: "222", name: "Hanau", city: "Frankfurt", countryCode: "DE" },
  { storeId: "223", name: "West Kley", city: "Dortmund", countryCode: "DE" },
  { storeId: "224", name: "Sindelfingen", city: "Stuttgart", countryCode: "DE" },
  { storeId: "225", name: "Ludwigsburg", city: "Stuttgart", countryCode: "DE" },
  { storeId: "226", name: "Grossburgwedel", city: "Hannover", countryCode: "DE" },
  { storeId: "227", name: "Saarlouis, Lisdorf", city: "Saarbrücken", countryCode: "DE" },
  { storeId: "228", name: "Brinkum", city: "Bremen", countryCode: "DE" },
  { storeId: "229", city: "Regensburg", countryCode: "DE" },
  { storeId: "245", name: "Altona", city: "Hamburg", countryCode: "DE" },
  { storeId: "289", city: "Lübeck", countryCode: "DE" },
  { storeId: "320", city: "Freiburg", countryCode: "DE" },
  { storeId: "321", name: "Süd", city: "Düsseldorf", countryCode: "DE" },
  { storeId: "322", name: "Wallau", city: "Wiesbaden", countryCode: "DE" },
  { storeId: "323", name: "Unna", city: "Dortmund", countryCode: "DE" },
  { storeId: "324", name: "Lichtenberg", city: "Berlin", countryCode: "DE" },
  { storeId: "325", name: "Moorfleet", city: "Hamburg", countryCode: "DE" },
  { storeId: "326", name: "Fürth", city: "Nürnberg", countryCode: "DE" },
  { storeId: "328", city: "Ulm", countryCode: "DE" },
  { storeId: "332", city: "Koblenz", countryCode: "DE" },
  { storeId: "333", city: "Kiel", countryCode: "DE" },
  { storeId: "343", name: "Taufkirchen", city: "München", countryCode: "DE" },
  { storeId: "369", city: "Siegen", countryCode: "DE" },
  { storeId: "393", name: "Niedereschbach", city: "Frankfurt", countryCode: "DE" },
  { storeId: "394", name: "Spandau", city: "Berlin", countryCode: "DE" },
  { storeId: "396", city: "Erfurt", countryCode: "DE" },
  { storeId: "397", city: "Mannheim", countryCode: "DE" },
  { storeId: "412", city: "Bremerhaven", countryCode: "DE" },
  { storeId: "421", name: "Tempelhof", city: "Berlin", countryCode: "DE" },
  { storeId: "425", city: "Duisburg", countryCode: "DE" },
  { storeId: "430", city: "Kaiserslautern", countryCode: "DE" },
  { storeId: "492", city: "Wuppertal", countryCode: "DE" },
  { storeId: "493", city: "Wetzlar", countryCode: "DE" },
  { storeId: "494", name: "Kaarst", city: "Düsseldorf", countryCode: "DE" },
  { storeId: "520", city: "Magdeburg", countryCode: "DE" },
  { storeId: "551", city: "Karlsruhe", countryCode: "DE" },
  { storeId: "1319", name: "Westpark", city: "Ingolstadt", countryCode: "DE" },
  // ── France ───────────────────────────────────────────────────────────────────
  { storeId: "018", city: "Avignon", countryCode: "FR" },
  { storeId: "051", name: "Hénin-Beaumont", city: "Lens", countryCode: "FR" },
  { storeId: "060", city: "Brest", countryCode: "FR" },
  { storeId: "082", name: "Evry", city: "Paris", countryCode: "FR" },
  { storeId: "083", name: "Plaisir", city: "Paris", countryCode: "FR" },
  { storeId: "086", city: "Dijon", countryCode: "FR" },
  { storeId: "130", name: "La Bastide Blanche", city: "Vitrolles", countryCode: "FR" },
  { storeId: "131", name: "Nord", city: "Paris", countryCode: "FR" },
  { storeId: "133", name: "Lomme", city: "Lille", countryCode: "FR" },
  { storeId: "134", city: "Bordeaux", countryCode: "FR" },
  { storeId: "163", city: "Rouen", countryCode: "FR" },
  { storeId: "177", city: "Rennes", countryCode: "FR" },
  { storeId: "198", city: "Reims", countryCode: "FR" },
  { storeId: "199", city: "Caen", countryCode: "FR" },
  { storeId: "239", city: "Strasbourg", countryCode: "FR" },
  { storeId: "240", name: "Villiers", city: "Paris", countryCode: "FR" },
  { storeId: "242", name: "Roques", city: "Toulouse", countryCode: "FR" },
  { storeId: "260", name: "La Maxe", city: "Metz", countryCode: "FR" },
  { storeId: "285", city: "Velizy", countryCode: "FR" },
  { storeId: "310", city: "Bayonne", countryCode: "FR" },
  { storeId: "315", name: "La Valette-du-Var", city: "Toulon", countryCode: "FR" },
  { storeId: "316", city: "Nantes", countryCode: "FR" },
  { storeId: "345", city: "Clermont-Ferrand", countryCode: "FR" },
  { storeId: "389", name: "Franconville", city: "Paris", countryCode: "FR" },
  { storeId: "402", city: "Montpellier", countryCode: "FR" },
  { storeId: "431", city: "Saint-Étienne", countryCode: "FR" },
  { storeId: "432", name: "Thiais", city: "Paris", countryCode: "FR" },
  { storeId: "433", name: "La Valentine", city: "Marseille", countryCode: "FR" },
  { storeId: "434", city: "Tours", countryCode: "FR" },
  { storeId: "435", city: "Grenoble", countryCode: "FR" },
  { storeId: "444", city: "Mulhouse", countryCode: "FR" },
  { storeId: "487", city: "Orléans", countryCode: "FR" },
  { storeId: "518", name: "St. Isidore", city: "Nice", countryCode: "FR" },
  { storeId: "562", name: "Grand Parilly", city: "Lyon", countryCode: "FR" },
  { storeId: "719", city: "Paris Italie Deux", countryCode: "FR" },
  { storeId: "1300", name: "Family Village", city: "Limoges", countryCode: "FR" },
  { storeId: "1301", name: "Les Hunaudières", city: "Le Mans", countryCode: "FR" },
  { storeId: "1328", name: "Atoll", city: "Angers", countryCode: "FR" },
  // ── Italy ────────────────────────────────────────────────────────────────────
  { storeId: "029", city: "Pescara", countryCode: "IT" },
  { storeId: "098", city: "Catania", countryCode: "IT" },
  { storeId: "111", city: "Rimini", countryCode: "IT" },
  { storeId: "116", city: "Villesse", countryCode: "IT" },
  { storeId: "231", name: "Casalecchio", city: "Bologna", countryCode: "IT" },
  { storeId: "232", city: "Genova", countryCode: "IT" },
  { storeId: "233", name: "Carugate", city: "Milano", countryCode: "IT" },
  { storeId: "234", name: "Anagnina", city: "Rome", countryCode: "IT" },
  { storeId: "295", name: "San Giuliano", city: "Milano", countryCode: "IT" },
  { storeId: "303", city: "Parma", countryCode: "IT" },
  { storeId: "314", city: "Pisa", countryCode: "IT" },
  { storeId: "352", city: "Firenze", countryCode: "IT" },
  { storeId: "353", city: "Napoli", countryCode: "IT" },
  { storeId: "354", name: "Roncadelle", city: "Brescia", countryCode: "IT" },
  { storeId: "355", city: "Padova", countryCode: "IT" },
  { storeId: "356", city: "Bari", countryCode: "IT" },
  { storeId: "427", name: "Porta di Roma", city: "Rome", countryCode: "IT" },
  { storeId: "455", name: "Corsico", city: "Milano", countryCode: "IT" },
  { storeId: "456", name: "Collegno", city: "Torino", countryCode: "IT" },
  { storeId: "457", city: "Ancona", countryCode: "IT" },
  { storeId: "458", city: "Salerno", countryCode: "IT" },
  { storeId: "682", name: "Fiumicino", city: "Rome", countryCode: "IT" },
  { storeId: "704", name: "Elmas", city: "Cagliari", countryCode: "IT" },
  { storeId: "1330", name: "CC Cavallino", city: "Lecce", countryCode: "IT" },
  { storeId: "1337", name: "Quasar Village", city: "Perugia", countryCode: "IT" },
  // ── Sweden ───────────────────────────────────────────────────────────────────
  { storeId: "012", name: "Kungens Kurva", city: "Stockholm", countryCode: "SE" },
  { storeId: "017", city: "Linköping", countryCode: "SE" },
  { storeId: "019", name: "Barkarby", city: "Stockholm", countryCode: "SE" },
  { storeId: "020", city: "Västerås", countryCode: "SE" },
  { storeId: "053", city: "Uddevalla", countryCode: "SE" },
  { storeId: "070", city: "Uppsala", countryCode: "SE" },
  { storeId: "106", name: "Marieberg", city: "Örebro", countryCode: "SE" },
  { storeId: "109", city: "Jönköping", countryCode: "SE" },
  { storeId: "122", city: "Gävle", countryCode: "SE" },
  { storeId: "248", city: "Borlänge", countryCode: "SE" },
  { storeId: "268", city: "Älmhult", countryCode: "SE" },
  { storeId: "398", name: "Bäckebol", city: "Göteborg", countryCode: "SE" },
  { storeId: "416", city: "Umeå", countryCode: "SE" },
  { storeId: "445", name: "Svågertorp", city: "Malmö", countryCode: "SE" },
  { storeId: "467", name: "Birsta", city: "Sundsvall", countryCode: "SE" },
  { storeId: "468", city: "Helsingborg", countryCode: "SE" },
  { storeId: "469", city: "Kalmar", countryCode: "SE" },
  { storeId: "470", city: "Haparanda", countryCode: "SE" },
  { storeId: "471", city: "Karlstad", countryCode: "SE" },
  { storeId: "589", city: "Kållered", countryCode: "SE" },
  { storeId: "669", name: "Gallerian", city: "Stockholm", countryCode: "SE" },
  { storeId: "1015", name: "MoS", city: "Stockholm", countryCode: "SE" },
  // ── Spain ────────────────────────────────────────────────────────────────────
  { storeId: "030", city: "Valladolid", countryCode: "ES" },
  { storeId: "031", name: "Alcorcon", city: "Madrid", countryCode: "ES" },
  { storeId: "171", name: "Sabadell", city: "Barcelona", countryCode: "ES" },
  { storeId: "276", name: "Barakaldo", city: "Bilbao", countryCode: "ES" },
  { storeId: "277", city: "Jerez", countryCode: "ES" },
  { storeId: "280", name: "Badalona", city: "Barcelona", countryCode: "ES" },
  { storeId: "282", name: "San Sebastián de los Reyes", city: "Madrid", countryCode: "ES" },
  { storeId: "283", city: "Sevilla", countryCode: "ES" },
  { storeId: "304", city: "Malaga", countryCode: "ES" },
  { storeId: "339", name: "Alfafar", city: "Valencia", countryCode: "ES" },
  { storeId: "406", name: "Hospitalet, Gran Via", city: "Barcelona", countryCode: "ES" },
  { storeId: "428", city: "Asturias", countryCode: "ES" },
  { storeId: "449", city: "Murcia", countryCode: "ES" },
  { storeId: "497", city: "Zaragoza", countryCode: "ES" },
  { storeId: "498", name: "Ensanche de Vallecas", city: "Madrid", countryCode: "ES" },
  { storeId: "502", city: "A Coruña", countryCode: "ES" },
  { storeId: "674", name: "Torrejon", city: "Madrid", countryCode: "ES" },
  { storeId: "691", name: "La Rambla", city: "Almería", countryCode: "ES" },
  { storeId: "717", name: "El Alisal", city: "Santander", countryCode: "ES" },
  { storeId: "1027", name: "La Galaria", city: "Pamplona", countryCode: "ES" },
  { storeId: "1173", city: "Vitoria-Gasteiz", countryCode: "ES" },
  { storeId: "1245", name: "Carrer Astúries", city: "Girona", countryCode: "ES" },
  { storeId: "1346", name: "Parc d'Oci", city: "Sant Pere de Ribes", countryCode: "ES" },
  // ── The Netherlands ──────────────────────────────────────────────────────────
  { storeId: "087", city: "Eindhoven", countryCode: "NL" },
  { storeId: "088", city: "Amsterdam", countryCode: "NL" },
  { storeId: "089", city: "Heerlen", countryCode: "NL" },
  { storeId: "151", city: "Delft", countryCode: "NL" },
  { storeId: "270", city: "Utrecht", countryCode: "NL" },
  { storeId: "272", name: "Duiven", city: "Arnhem", countryCode: "NL" },
  { storeId: "274", city: "Barendrecht", countryCode: "NL" },
  { storeId: "312", city: "Hengelo", countryCode: "NL" },
  { storeId: "378", city: "Haarlem", countryCode: "NL" },
  { storeId: "391", city: "Zwolle", countryCode: "NL" },
  { storeId: "403", city: "Breda", countryCode: "NL" },
  { storeId: "404", city: "Groningen", countryCode: "NL" },
  { storeId: "415", city: "Amersfoort", countryCode: "NL" },
  // ── Poland ───────────────────────────────────────────────────────────────────
  { storeId: "188", city: "Janki", countryCode: "PL" },
  { storeId: "203", city: "Gdańsk", countryCode: "PL" },
  { storeId: "204", city: "Kraków", countryCode: "PL" },
  { storeId: "205", city: "Poznań", countryCode: "PL" },
  { storeId: "294", city: "Wrocław", countryCode: "PL" },
  { storeId: "306", city: "Katowice", countryCode: "PL" },
  { storeId: "307", name: "Targówek", city: "Warszawa", countryCode: "PL" },
  { storeId: "311", city: "Lublin", countryCode: "PL" },
  { storeId: "329", city: "Łódź", countryCode: "PL" },
  { storeId: "429", city: "Bydgoszcz", countryCode: "PL" },
  { storeId: "583", city: "Szczecin", countryCode: "PL" },
  { storeId: "1224", name: "Gemini Park", city: "Bielsko-Biala", countryCode: "PL" },
  { storeId: "1322", name: "Zielone Wzgórze", city: "Bialystok", countryCode: "PL" },
  // ── Denmark ──────────────────────────────────────────────────────────────────
  { storeId: "005", city: "Ålborg", countryCode: "DK" },
  { storeId: "094", name: "Tåstrup", city: "Copenhagen", countryCode: "DK" },
  { storeId: "121", name: "Gentofte", city: "Copenhagen", countryCode: "DK" },
  { storeId: "172", city: "Odense", countryCode: "DK" },
  { storeId: "298", city: "Århus", countryCode: "DK" },
  { storeId: "686", name: "Dybboelsbro", city: "Copenhagen", countryCode: "DK" },
  // ── Finland ──────────────────────────────────────────────────────────────────
  { storeId: "008", city: "Tampere", countryCode: "FI" },
  { storeId: "202", city: "Espoo", countryCode: "FI" },
  { storeId: "208", city: "Kuopio", countryCode: "FI" },
  { storeId: "301", name: "Raisio", city: "Turku", countryCode: "FI" },
  { storeId: "422", city: "Vantaa", countryCode: "FI" },
  { storeId: "1348", name: "Maili", city: "Lahti", countryCode: "FI" },
  // ── Japan ────────────────────────────────────────────────────────────────────
  { storeId: "189", name: "Shingu", city: "Fukuoka", countryCode: "JP" },
  { storeId: "359", name: "Tachikawa", city: "Tokyo", countryCode: "JP" },
  { storeId: "392", city: "Sendai", countryCode: "JP" },
  { storeId: "447", name: "Bay", city: "Tokyo", countryCode: "JP" },
  { storeId: "448", name: "Kohoku", city: "Tokyo", countryCode: "JP" },
  { storeId: "486", name: "Port Island", city: "Kobe", countryCode: "JP" },
  { storeId: "496", name: "Tsuruhama", city: "Osaka", countryCode: "JP" },
  { storeId: "509", name: "Nagakute", city: "Nagoya", countryCode: "JP" },
  { storeId: "697", name: "Maebashi", city: "Gunma", countryCode: "JP" },
  { storeId: "887", name: "Shin Misato", city: "Tokyo", countryCode: "JP" },
  { storeId: "1176", name: "Bay Quarter", city: "Yokohama", countryCode: "JP" },
  { storeId: "1324", name: "Lalaport", city: "Toyosu", countryCode: "JP" },
  // ── Czechia ──────────────────────────────────────────────────────────────────
  { storeId: "178", name: "Zlicin", city: "Praha", countryCode: "CZ" },
  { storeId: "278", city: "Brno", countryCode: "CZ" },
  { storeId: "309", city: "Ostrava", countryCode: "CZ" },
  { storeId: "408", name: "Cerny Most", city: "Praha", countryCode: "CZ" },
  // ── Austria ──────────────────────────────────────────────────────────────────
  { storeId: "085", name: "Vösendorf", city: "Wien", countryCode: "AT" },
  { storeId: "090", name: "Nord", city: "Wien", countryCode: "AT" },
  { storeId: "155", city: "Klagenfurt", countryCode: "AT" },
  { storeId: "273", city: "Innsbruck", countryCode: "AT" },
  { storeId: "386", city: "Salzburg", countryCode: "AT" },
  { storeId: "387", city: "Graz", countryCode: "AT" },
  { storeId: "388", name: "Haid", city: "Linz", countryCode: "AT" },
  { storeId: "587", name: "Westbahnhof", city: "Wien", countryCode: "AT" },
  // ── Belgium ──────────────────────────────────────────────────────────────────
  // IKEA's Dutch list calls Arlon "Aarlen" and Mons "Bergen".
  { storeId: "169", city: "Gent", countryCode: "BE" },
  { storeId: "179", name: "Wilrijk", city: "Antwerpen", countryCode: "BE" },
  { storeId: "375", city: "Liège", countryCode: "BE" },
  { storeId: "376", name: "Zaventem", city: "Brussel", countryCode: "BE" },
  { storeId: "423", city: "Mons", countryCode: "BE" },
  { storeId: "452", city: "Hasselt", countryCode: "BE" },
  { storeId: "482", name: "Anderlecht", city: "Brussel", countryCode: "BE" },
  { storeId: "483", city: "Arlon", countryCode: "BE" },
  // ── Switzerland ──────────────────────────────────────────────────────────────
  { storeId: "078", name: "Aubonne", city: "Lausanne", countryCode: "CH" },
  { storeId: "079", name: "Spreitenbach", city: "Zürich", countryCode: "CH" },
  { storeId: "101", name: "Grancia", city: "Lugano", countryCode: "CH" },
  { storeId: "275", name: "Rothenburg", city: "Luzern", countryCode: "CH" },
  { storeId: "290", name: "Lyssach", city: "Bern", countryCode: "CH" },
  { storeId: "291", name: "Dietlikon", city: "Zürich", countryCode: "CH" },
  { storeId: "292", name: "Pratteln", city: "Basel", countryCode: "CH" },
  { storeId: "688", name: "Riddes", city: "Sion", countryCode: "CH" },
  { storeId: "917", city: "St. Gallen", countryCode: "CH" },
  { storeId: "918", name: "Vernier", city: "Geneva", countryCode: "CH" },
  // ── Portugal ─────────────────────────────────────────────────────────────────
  { storeId: "001", name: "Loures", city: "Lisboa", countryCode: "PT" },
  { storeId: "009", name: "Matosinhos", city: "Porto", countryCode: "PT" },
  { storeId: "367", name: "Amadora", city: "Lisboa", countryCode: "PT" },
  { storeId: "453", city: "Loulé", countryCode: "PT" },
  { storeId: "499", city: "Braga", countryCode: "PT" },
  { storeId: "1325", name: "Mondego Retail Park", city: "Coimbra", countryCode: "PT" },
  // ── Hungary ──────────────────────────────────────────────────────────────────
  { storeId: "180", name: "Örs vezér tere", city: "Budapest", countryCode: "HU" },
  { storeId: "182", name: "Budaörs", city: "Budapest", countryCode: "HU" },
  { storeId: "507", name: "Soroksár", city: "Budapest", countryCode: "HU" },
  // ── Slovakia ─────────────────────────────────────────────────────────────────
  { storeId: "489", city: "Bratislava", countryCode: "SK" },
  // ── Slovenia ─────────────────────────────────────────────────────────────────
  { storeId: "528", city: "Ljubljana", countryCode: "SI" },
  // ── Croatia ──────────────────────────────────────────────────────────────────
  { storeId: "021", city: "Zagreb", countryCode: "HR" },
  // ── Serbia ───────────────────────────────────────────────────────────────────
  { storeId: "050", city: "Belgrade", countryCode: "RS" },
  // ── Romania ──────────────────────────────────────────────────────────────────
  { storeId: "059", name: "Baneasa", city: "Bucharest", countryCode: "RO" },
  { storeId: "500", name: "Pallady", city: "Bucharest", countryCode: "RO" },
  { storeId: "664", city: "Timisoara", countryCode: "RO" },
  { storeId: "1364", name: "Rahova", city: "Bucharest", countryCode: "RO" },
  // ── Estonia ──────────────────────────────────────────────────────────────────
  { storeId: "648", city: "Tallinn", countryCode: "EE" },
  // ── Latvia ───────────────────────────────────────────────────────────────────
  { storeId: "516", city: "Riga", countryCode: "LV" },
  // ── Lithuania ────────────────────────────────────────────────────────────────
  { storeId: "235", city: "Vilnius", countryCode: "LT" },
  // ── India ────────────────────────────────────────────────────────────────────
  { storeId: "501", name: "Hitech City", city: "Hyderabad", countryCode: "IN" },
  { storeId: "545", name: "Navi Mumbai", city: "Mumbai", countryCode: "IN" },
  { storeId: "578", name: "Nagasandra", city: "Bangalore", countryCode: "IN" },
  { storeId: "629", name: "Worli", city: "Mumbai", countryCode: "IN" },
  { storeId: "1133", name: "Pacific Mall", city: "Delhi", countryCode: "IN" },
  { storeId: "1140", name: "Konanakunte", city: "Bangalore", countryCode: "IN" },
  { storeId: "1227", name: "Phoenix Marketcity", city: "Pune", countryCode: "IN" },
  { storeId: "1239", name: "DLF Avenue Mall Saket", city: "Delhi", countryCode: "IN" },
  // ── China ────────────────────────────────────────────────────────────────────
  { storeId: "058", name: "Dongli", city: "Tianjin", countryCode: "CN" },
  { storeId: "214", name: "Xihongmen", city: "Beijing", countryCode: "CN" },
  { storeId: "279", city: "Ningbo", countryCode: "CN" },
  { storeId: "330", city: "Chongqing", countryCode: "CN" },
  { storeId: "340", city: "Wuhan", countryCode: "CN" },
  { storeId: "401", city: "Hangzhou", countryCode: "CN" },
  { storeId: "418", name: "Chenghua", city: "Chengdu", countryCode: "CN" },
  { storeId: "424", name: "Fengdong", city: "Xi'an", countryCode: "CN" },
  { storeId: "459", city: "Foshan", countryCode: "CN" },
  { storeId: "466", name: "Gaoxin", city: "Chengdu", countryCode: "CN" },
  { storeId: "481", city: "Nanjing", countryCode: "CN" },
  { storeId: "484", city: "Suzhou", countryCode: "CN" },
  { storeId: "495", city: "Dalian", countryCode: "CN" },
  { storeId: "521", city: "Jinan", countryCode: "CN" },
  { storeId: "572", city: "Zhengzhou", countryCode: "CN" },
  { storeId: "581", city: "Changsha", countryCode: "CN" },
  { storeId: "584", name: "Tianhe", city: "Guangzhou", countryCode: "CN" },
  { storeId: "601", city: "Qingdao", countryCode: "CN" },
  { storeId: "621", city: "Kunming", countryCode: "CN" },
  { storeId: "624", city: "Fuzhou", countryCode: "CN" },
  { storeId: "630", city: "Nanning", countryCode: "CN" },
  { storeId: "667", name: "Yanta", city: "Xi'an", countryCode: "CN" },
  { storeId: "672", name: "Linkong", city: "Shanghai", countryCode: "CN" },
  { storeId: "673", city: "Hefei", countryCode: "CN" },
  { storeId: "802", name: "Siyuanqiao", city: "Beijing", countryCode: "CN" },
  { storeId: "833", city: "Shenzhen", countryCode: "CN" },
  { storeId: "856", name: "Xuhui", city: "Shanghai", countryCode: "CN" },
  { storeId: "885", name: "Beicai", city: "Shanghai", countryCode: "CN" },
  { storeId: "886", city: "Shenyang", countryCode: "CN" },
  { storeId: "1134", name: "Baoan", city: "Shenzhen", countryCode: "CN" },
  { storeId: "1278", city: "Wuxi", countryCode: "CN" },
  { storeId: "1279", city: "Dongguan", countryCode: "CN" },
  { storeId: "1295", name: "Tongzhou", city: "Beijing", countryCode: "CN" },
  { storeId: "1299", name: "Chaoyang Longfor", city: "Beijing", countryCode: "CN" },
  // ── Singapore ────────────────────────────────────────────────────────────────
  { storeId: "022", name: "Tampines", city: "Singapore", countryCode: "SG" },
  { storeId: "045", name: "Alexandra", city: "Singapore", countryCode: "SG" },
  { storeId: "650", name: "Jurong", city: "Singapore", countryCode: "SG" },
  // ── Malaysia ─────────────────────────────────────────────────────────────────
  { storeId: "362", name: "Cheras", city: "Kuala Lumpur", countryCode: "MY" },
  { storeId: "438", name: "Damansara", city: "Petaling Jaya", countryCode: "MY" },
  { storeId: "477", name: "Tebrau", city: "Johor Bahru", countryCode: "MY" },
  { storeId: "566", name: "Batu Kawan", city: "Penang", countryCode: "MY" },
  { storeId: "779", city: "Kuching", countryCode: "MY" },
  // ── Thailand ─────────────────────────────────────────────────────────────────
  { storeId: "057", name: "Bangna", city: "Bangkok", countryCode: "TH" },
  { storeId: "479", name: "Bang Yai", city: "Nonthaburi", countryCode: "TH" },
  { storeId: "694", name: "Sukhumvit", city: "Bangkok", countryCode: "TH" },
  // ── Philippines ──────────────────────────────────────────────────────────────
  { storeId: "590", name: "Pasay", city: "Manila", countryCode: "PH" },
  { storeId: "774", name: "Mandaue", city: "Cebu", countryCode: "PH" },
  // ── New Zealand ──────────────────────────────────────────────────────────────
  { storeId: "614", name: "Sylvia Park", city: "Auckland", countryCode: "NZ" },
  // ── Mexico ───────────────────────────────────────────────────────────────────
  { storeId: "612", name: "Oceania", city: "Mexico City", countryCode: "MX" },
  { storeId: "652", city: "Puebla", countryCode: "MX" },
  { storeId: "683", name: "Expo", city: "Guadalajara", countryCode: "MX" },
  // ── Chile ────────────────────────────────────────────────────────────────────
  { storeId: "594", name: "Open Kennedy", city: "Santiago", countryCode: "CL" },
  { storeId: "636", name: "Plaza Oeste", city: "Santiago", countryCode: "CL" },
  // ── Colombia ─────────────────────────────────────────────────────────────────
  { storeId: "661", name: "NQS", city: "Bogotá", countryCode: "CO" },
  { storeId: "692", city: "Cali", countryCode: "CO" },
  { storeId: "693", city: "Medellín", countryCode: "CO" },
  // ── United Arab Emirates ─────────────────────────────────────────────────────
  { storeId: "055", name: "Yas Island", city: "Abu Dhabi", countryCode: "AE" },
  { storeId: "218", name: "Festival City", city: "Dubai", countryCode: "AE" },
  { storeId: "554", name: "Jebel Ali", city: "Dubai", countryCode: "AE" },
  { storeId: "700", name: "Jimi Mall", city: "Al Ain", countryCode: "AE" },
  // ── Saudi Arabia ─────────────────────────────────────────────────────────────
  { storeId: "065", city: "Dhahran", countryCode: "SA" },
  { storeId: "110", city: "Jeddah", countryCode: "SA" },
  { storeId: "197", name: "Eastern Ring Road", city: "Riyadh", countryCode: "SA" },
  { storeId: "608", name: "Thumamah", city: "Riyadh", countryCode: "SA" },
  { storeId: "703", city: "Medina", countryCode: "SA" },
  // ── Kuwait ───────────────────────────────────────────────────────────────────
  { storeId: "219", name: "The Avenues", city: "Kuwait City", countryCode: "KW" },
  { storeId: "677", name: "The Warehouse", city: "Kuwait City", countryCode: "KW" },
  // ── Qatar ────────────────────────────────────────────────────────────────────
  { storeId: "244", city: "Doha", countryCode: "QA" },
  // ── Bahrain ──────────────────────────────────────────────────────────────────
  { storeId: "491", city: "Manama", countryCode: "BH" },
  // ── Oman ─────────────────────────────────────────────────────────────────────
  { storeId: "597", city: "Muscat", countryCode: "OM" },
  // ── Jordan ───────────────────────────────────────────────────────────────────
  { storeId: "237", city: "Amman", countryCode: "JO" },
  // ── Egypt ────────────────────────────────────────────────────────────────────
  { storeId: "258", name: "Festival City", city: "Cairo", countryCode: "EG" },
  { storeId: "631", name: "Mall of Arabia", city: "Giza", countryCode: "EG" },
  // ── Morocco ──────────────────────────────────────────────────────────────────
  { storeId: "269", name: "Zenata", city: "Casablanca", countryCode: "MA" },
  { storeId: "654", city: "Tetouan", countryCode: "MA" },
  // ── Israel ───────────────────────────────────────────────────────────────────
  { storeId: "206", city: "Netanya", countryCode: "IL" },
  { storeId: "217", city: "Rishon LeZion", countryCode: "IL" },
  { storeId: "318", city: "Kiryat Ata", countryCode: "IL" },
  { storeId: "531", city: "Beersheba", countryCode: "IL" },
  { storeId: "613", city: "Eshtaol", countryCode: "IL" },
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
