import { spawn } from "child_process";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const server = spawn("node", [join(__dirname, "dist/index.js")], {
  stdio: ["pipe", "pipe", "pipe"],
});

let failed = false;
const log = console.log.bind(console);
console.log = (...args) => {
  if (/FAIL|MISMATCH/.test(args.join(" "))) failed = true;
  log(...args);
};

let lines = [];
/** Who waits for the answer to a request of call(), by its id. */
const waitingCalls = new Map();
let _buf = "";
server.stdout.on("data", (d) => {
  _buf += d.toString();
  let idx;
  while ((idx = _buf.indexOf("\n")) !== -1) {
    const line = _buf.slice(0, idx);
    _buf = _buf.slice(idx + 1);
    if (!line.trim()) continue;
    const waiting = waitingCalls.get(JSON.parse(line).id);
    if (waiting) waiting(JSON.parse(line));
    else lines.push(line);
  }
});
server.stderr.on("data", (d) => process.stderr.write(d));

function send(msg) {
  server.stdin.write(JSON.stringify(msg) + "\n");
}

const LEFT_OUT_REASONS = ["unknown_store", "not_stocked", "store_error", "not_sold_here", "no_quantity", "below_min_quantity"];

// A ranking tool's answer: { stores, searched, leftOut }, where every store asked is ranked, left out with a reason, or below the maxResults cut.
function rankingOk(d, searched) {
  return (
    Array.isArray(d.stores) &&
    Array.isArray(d.leftOut) &&
    d.searched === searched &&
    d.stores.length + d.leftOut.length <= searched &&
    d.stores.every((r) => typeof r.storeId === "string" && typeof r.storeLabel === "string" && (r.quantity === undefined || typeof r.quantity === "number")) &&
    d.leftOut.every((r) => typeof r.storeLabel === "string" && LEFT_OUT_REASONS.includes(r.reason))
  );
}

function leftOutText(d) {
  return d.leftOut.map((r) => `${r.storeId}:${r.reason}`).join(", ") || "none";
}

function readNext(timeout = 10000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), timeout);
    const check = () => {
      if (lines.length > 0) {
        clearTimeout(t);
        resolve(JSON.parse(lines.shift()));
      } else {
        setTimeout(check, 50);
      }
    };
    check();
  });
}

try {
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
  const init = await readNext();
  console.log("INIT:", init.result?.serverInfo?.name ?? JSON.stringify(init).slice(0, 80));

  send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });

  send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
  const list = await readNext();
  console.log("TOOLS:", list.result?.tools?.map((t) => t.name));

  // search_products
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_products", arguments: { query: "billy", size: 1 } } });
  const sp = await readNext(15000);
  if (sp.error) {
    console.log("search_products FAIL:", JSON.stringify(sp.error));
  } else {
    const d = JSON.parse(sp.result.content[0].text);
    const item = d.items?.[0];
    console.log("search_products OK — total:", d.total, "name:", item?.name, "itemNo:", item?.itemNo);
  }

  // check_store_stock — standard 3-digit (399 Burbank CA)
  send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "399" } } });
  const cs = await readNext(10000);
  if (cs.error) {
    console.log("check_store_stock[399] FAIL:", JSON.stringify(cs.error));
  } else {
    const d = JSON.parse(cs.result.content[0].text);
    console.log("check_store_stock[399] OK — label:", d.storeLabel, "qty:", d.quantity, "status:", d.messageType);
  }

  // check_store_stock — leading-zero 3-digit (026 Canton MI)
  send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "026" } } });
  const cs026 = await readNext(10000);
  if (cs026.error) {
    console.log("check_store_stock[026] FAIL:", JSON.stringify(cs026.error));
  } else {
    const d = JSON.parse(cs026.result.content[0].text);
    console.log("check_store_stock[026] OK — label:", d.storeLabel, "qty:", d.quantity, "err:", d.errors?.[0]?.code ?? "none");
  }

  // check_store_stock — 4-digit (921 Brooklyn NY)
  send({ jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "921" } } });
  const cs921 = await readNext(10000);
  if (cs921.error) {
    console.log("check_store_stock[921] FAIL:", JSON.stringify(cs921.error));
  } else {
    const d = JSON.parse(cs921.result.content[0].text);
    console.log("check_store_stock[921] OK — label:", d.storeLabel, "qty:", d.quantity, "err:", d.errors?.[0]?.code ?? "none");
  }

  // check_store_stock — invalid store (999 → expect 405)
  send({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "999" } } });
  const cs999 = await readNext(10000);
  if (cs999.error) {
    console.log("check_store_stock[999] FAIL:", JSON.stringify(cs999.error));
  } else {
    const d = JSON.parse(cs999.result.content[0].text);
    const code = d.errors?.[0]?.code;
    console.log(`check_store_stock[999] ${code === 405 ? "OK (405 as expected)" : "MISMATCH — code: " + code}`);
  }

  // compare_store_stock — mixed: standard + leading-zero + 4-digit
  send({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "compare_store_stock", arguments: { itemNo: "20522046", storeIds: ["399", "026", "921"] } } });
  const cmp = await readNext(10000);
  if (cmp.error) {
    console.log("compare_store_stock FAIL:", JSON.stringify(cmp.error));
  } else {
    const d = JSON.parse(cmp.result.content[0].text);
    d.forEach((r) => {
      console.log(`compare_store_stock[${r.storeId}] — label: ${r.storeLabel ?? "none"} qty: ${r.quantity ?? "n/a"} err: ${r.errors?.[0]?.code ?? "none"}`);
    });
  }
  // find_best_store_for_item — explicit 3-store subset
  send({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "find_best_store_for_item", arguments: { itemNo: "20522046", storeIds: ["399", "026", "921"], maxResults: 3 } } });
  const best = await readNext(15000);
  if (best.error) {
    console.log("find_best_store_for_item FAIL:", JSON.stringify(best.error));
  } else {
    const d = JSON.parse(best.result.content[0].text);
    console.log(`find_best_store_for_item ${rankingOk(d, 3) ? "OK" : "SHAPE_MISMATCH"} — ${d.stores?.length} result(s), top: storeId=${d.stores?.[0]?.storeId} qty=${d.stores?.[0]?.quantity}, left out: ${leftOutText(d)}`);
  }
  // get_product_details
  send({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "get_product_details", arguments: { itemNo: "20522046" } } });
  const gpd = await readNext(15000);
  if (gpd.error) {
    console.log("get_product_details FAIL:", JSON.stringify(gpd.error));
  } else {
    const d = JSON.parse(gpd.result.content[0].text);
    const ok = d.itemNo === "20522046" && d.name && d.salesPrice?.amount;
    console.log(`get_product_details ${ok ? "OK" : "MISMATCH"} — name: ${d.name} type: ${d.typeName} price: ${d.salesPrice?.amount} measure: ${d.measureText}`);
  }
  // check_multi_item_stock — two real items at store 399
  send({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "check_multi_item_stock", arguments: { storeId: "399", itemNos: ["20522046", "40477340"] } } });
  const multi = await readNext(15000);
  if (multi.error) {
    console.log("check_multi_item_stock FAIL:", JSON.stringify(multi.error));
  } else {
    const d = JSON.parse(multi.result.content[0].text);
    const ordered = d[0]?.itemNo === "20522046" && d[1]?.itemNo === "40477340";
    const allArrayErrors = d.every((r) => Array.isArray(r.errors));
    console.log(`check_multi_item_stock ${ordered && allArrayErrors ? "OK" : "MISMATCH"} — items: ${d.length}, qty[0]: ${d[0]?.quantity}, qty[1]: ${d[1]?.quantity}`);
  }
  // check_store_stock — Canada store (149 North York, ON)
  send({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "149" } } });
  const csCA = await readNext(10000);
  if (csCA.error) {
    console.log("check_store_stock[149/CA] FAIL:", JSON.stringify(csCA.error));
  } else {
    const d = JSON.parse(csCA.result.content[0].text);
    const label = d.storeLabel ?? "none";
    console.log(`check_store_stock[149/CA] ${label.includes("CA") ? "OK" : "LABEL_MISMATCH"} — label: ${label} qty: ${d.quantity} err: ${d.errors?.[0]?.code ?? "none"}`);
  }

  // find_best_store_for_item — mixed US + Canada subset
  send({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "find_best_store_for_item", arguments: { itemNo: "20522046", storeIds: ["399", "039", "216", "149"], maxResults: 4 } } });
  const bestCA = await readNext(15000);
  if (bestCA.error) {
    console.log("find_best_store_for_item[mixed] FAIL:", JSON.stringify(bestCA.error));
  } else {
    const d = JSON.parse(bestCA.result.content[0].text);
    console.log(`find_best_store_for_item[mixed] ${rankingOk(d, 4) ? "OK" : "SHAPE_MISMATCH"} — ${d.stores?.length} result(s): ${d.stores?.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}, left out: ${leftOutText(d)}`);
  }

  // compare_store_stock — countryCode=CA (no storeIds)
  send({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "compare_store_stock", arguments: { itemNo: "20522046", countryCode: "CA" } } });
  const cmpCA = await readNext(60000);
  if (cmpCA.error) {
    console.log("compare_store_stock[countryCode=CA] FAIL:", JSON.stringify(cmpCA.error));
  } else {
    const d = JSON.parse(cmpCA.result.content[0].text);
    const allCA = d.every((r) => r.storeLabel?.match(/,\s+[A-Z]{2},\s+CA\)$/));
    console.log(`compare_store_stock[countryCode=CA] ${allCA ? "OK" : "LABEL_MISMATCH"} — ${d.length} store(s)`);
  }

  // find_best_store_for_item — countryCode filter (CA only, no storeIds)
  send({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "find_best_store_for_item", arguments: { itemNo: "20522046", countryCode: "CA", maxResults: 3 } } });
  const bestCCFilter = await readNext(30000);
  if (bestCCFilter.error) {
    console.log("find_best_store_for_item[countryCode=CA] FAIL:", JSON.stringify(bestCCFilter.error));
  } else {
    const d = JSON.parse(bestCCFilter.result.content[0].text);
    const allCA = [...(d.stores ?? []), ...(d.leftOut ?? [])].every((r) => String(r.storeLabel).endsWith("CA)"));
    console.log(`find_best_store_for_item[countryCode=CA] ${rankingOk(d, 16) && allCA ? "OK" : "SHAPE_MISMATCH"} — ${d.stores?.length} result(s): ${d.stores?.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}, searched: ${d.searched}, left out: ${leftOutText(d)}`);
  }

  // The ranking tools need a place: a call with none of near, countryCode and storeIds is an error, and asks IKEA nothing.
  for (const [name, args] of [
    ["find_best_store_for_item", { itemNo: "20522046" }],
    ["find_best_store_for_cart", { items: [{ itemNo: "20522046" }] }],
  ]) {
    send({ jsonrpc: "2.0", id: `${name}-no-place`, method: "tools/call", params: { name, arguments: args } });
    const r = await readNext(10000);
    const text = r.result?.content?.[0]?.text ?? JSON.stringify(r.error);
    const ok = r.result?.isError === true && text.includes("Say where to look: pass near");
    console.log(`${name}[no place] ${ok ? "OK (rejected)" : "MISMATCH"} — ${text.slice(0, 90)}`);
  }

  // find_best_store_for_cart — a known store and a made-up one
  send({ jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "find_best_store_for_cart", arguments: { items: [{ itemNo: "20522046" }], storeIds: ["256", "999"] } } });
  const cart = await readNext(15000);
  if (cart.error || cart.result?.isError) {
    console.log("find_best_store_for_cart FAIL:", JSON.stringify(cart.error ?? cart.result.content[0].text));
  } else {
    const d = JSON.parse(cart.result.content[0].text);
    const ok = rankingOk(d, 2) && d.stores[0]?.storeId === "256" && d.leftOut[0]?.storeId === "999" && d.leftOut[0]?.reason === "unknown_store";
    console.log(`find_best_store_for_cart ${ok ? "OK" : "MISMATCH"} — ranked: ${d.stores?.map((r) => `${r.storeId}(${r.fulfilledCount}/${r.totalCount})`).join(", ")}, left out: ${leftOutText(d)}`);
  }

  // ── Countries outside North America ─────────────────────────────────────────
  // One row per country: a search in its language and currency, a stock check at one of its stores, a foreign item
  // there (no quantity, and what that market's stock API answers for it), a country-wide comparison and its store list.
  // The foreign item is the US item 20522046 unless the market sells it; then the row names one in foreignItem.
  const COUNTRIES = [
    { code: "NO", locale: "no/no", query: "billy", itemNo: "00263850", storeId: "095", currency: "NOK", stores: 8, foreign: { inRange: false, errors: "" } },
    { code: "KR", locale: "kr/ko", query: "billy", itemNo: "00522047", storeId: "522", currency: "KRW", stores: 6, foreign: { inRange: null, errors: "404" } },
    { code: "GB", locale: "gb/en", query: "billy", itemNo: "00263850", storeId: "113", currency: "GBP", stores: 26, foreign: { inRange: false, errors: "" } },
    { code: "IE", locale: "ie/en", query: "billy", itemNo: "00263850", storeId: "038", currency: "EUR", stores: 2, foreign: { inRange: false, errors: "" } },
    { code: "AU", locale: "au/en", query: "billy", itemNo: "10616564", storeId: "557", currency: "AUD", stores: 10, foreign: { inRange: null, errors: "404" } },
    { code: "DE", locale: "de/de", query: "billy", itemNo: "50508652", storeId: "324", currency: "EUR", stores: 55, foreign: { inRange: false, errors: "" } },
    { code: "FR", locale: "fr/fr", query: "billy", itemNo: "20522046", storeId: "131", currency: "EUR", stores: 38, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "IT", locale: "it/it", query: "billy", itemNo: "20522046", storeId: "234", currency: "EUR", stores: 25, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "SE", locale: "se/sv", query: "billy", itemNo: "00263850", storeId: "012", currency: "SEK", stores: 22, foreign: { inRange: false, errors: "" } },
    { code: "ES", locale: "es/es", query: "billy", itemNo: "20522046", storeId: "498", currency: "EUR", stores: 23, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "NL", locale: "nl/nl", query: "billy", itemNo: "00263850", storeId: "088", currency: "EUR", stores: 13, foreign: { inRange: false, errors: "" } },
    { code: "PL", locale: "pl/pl", query: "billy", itemNo: "00263850", storeId: "307", currency: "PLN", stores: 13, foreign: { inRange: false, errors: "" } },
    { code: "DK", locale: "dk/da", query: "billy", itemNo: "00263850", storeId: "094", currency: "DKK", stores: 6, foreign: { inRange: false, errors: "" } },
    { code: "FI", locale: "fi/fi", query: "billy", itemNo: "00263850", storeId: "202", currency: "EUR", stores: 6, foreign: { inRange: false, errors: "" } },
    { code: "JP", locale: "jp/ja", query: "billy", itemNo: "00522047", storeId: "447", currency: "JPY", stores: 12, foreign: { inRange: null, errors: "404" } },
    { code: "CZ", locale: "cz/cs", query: "billy", itemNo: "00263850", storeId: "178", currency: "CZK", stores: 4, foreign: { inRange: false, errors: "" } },
    { code: "AT", locale: "at/de", query: "billy", itemNo: "00263850", storeId: "090", currency: "EUR", stores: 8, foreign: { inRange: false, errors: "" } },
    { code: "BE", locale: "be/nl", query: "billy", itemNo: "50508652", storeId: "375", currency: "EUR", stores: 8, foreign: { inRange: false, errors: "" } },
    { code: "CH", locale: "ch/de", query: "billy", itemNo: "00263850", storeId: "079", currency: "CHF", stores: 10, foreign: { inRange: false, errors: "" } },
    { code: "PT", locale: "pt/pt", query: "billy", itemNo: "20522046", storeId: "001", currency: "EUR", stores: 6, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "HU", locale: "hu/hu", query: "billy", itemNo: "50263838", storeId: "507", currency: "HUF", stores: 3, foreign: { inRange: false, errors: "" } },
    { code: "SK", locale: "sk/sk", query: "billy", itemNo: "50263838", storeId: "489", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "SI", locale: "si/sl", query: "billy", itemNo: "50263838", storeId: "528", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "HR", locale: "hr/hr", query: "billy", itemNo: "00263850", storeId: "021", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "RS", locale: "rs/sr", query: "billy", itemNo: "50263838", storeId: "050", currency: "RSD", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "RO", locale: "ro/ro", query: "billy", itemNo: "00263850", storeId: "500", currency: "RON", stores: 4, foreign: { inRange: false, errors: "" } },
    { code: "EE", locale: "ee/et", query: "billy", itemNo: "29487840", storeId: "648", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "LV", locale: "lv/lv", query: "billy", itemNo: "29487840", storeId: "516", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "LT", locale: "lt/lt", query: "billy", itemNo: "29487840", storeId: "235", currency: "EUR", stores: 1, foreign: { inRange: false, errors: "" } },
    { code: "IN", locale: "in/en", query: "billy", itemNo: "00522047", storeId: "501", currency: "INR", stores: 8, foreign: { inRange: null, errors: "404" } },
    { code: "CN", locale: "cn/zh", query: "billy", itemNo: "59545297", storeId: "885", currency: "CNY", stores: 34, foreign: { inRange: null, errors: "404" } },
    { code: "SG", locale: "sg/en", query: "billy", itemNo: "00522047", storeId: "022", currency: "SGD", stores: 3, foreign: { inRange: null, errors: "404" } },
    { code: "MY", locale: "my/en", query: "billy", itemNo: "30508653", storeId: "362", currency: "MYR", stores: 5, foreign: { inRange: null, errors: "404" } },
    { code: "TH", locale: "th/th", query: "billy", itemNo: "00522047", storeId: "057", currency: "THB", stores: 3, foreign: { inRange: null, errors: "404" } },
    { code: "PH", locale: "ph/en", query: "billy", itemNo: "00522047", storeId: "590", currency: "PHP", stores: 2, foreign: { inRange: null, errors: "404" } },
    { code: "NZ", locale: "nz/en", query: "billy", itemNo: "10616564", storeId: "614", currency: "NZD", stores: 1, foreign: { inRange: null, errors: "404" } },
    { code: "MX", locale: "mx/es", query: "billy", itemNo: "20522046", storeId: "683", currency: "MXN", stores: 3, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "CL", locale: "cl/es", query: "billy", itemNo: "50263838", storeId: "594", currency: "CLP", stores: 2, foreign: { inRange: false, errors: "" } },
    { code: "CO", locale: "co/es", query: "billy", itemNo: "50522040", storeId: "692", currency: "COP", stores: 3, foreignItem: "00263850", foreign: { inRange: null, errors: "404" } },
    { code: "AE", locale: "ae/en", query: "billy", itemNo: "20522046", storeId: "055", currency: "AED", stores: 4, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "SA", locale: "sa/en", query: "billy", itemNo: "40477340", storeId: "065", currency: "SAR", stores: 5, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "KW", locale: "kw/en", query: "billy", itemNo: "20522046", storeId: "219", currency: "KWD", stores: 2, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "QA", locale: "qa/en", query: "billy", itemNo: "20522046", storeId: "244", currency: "QAR", stores: 1, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "BH", locale: "bh/en", query: "billy", itemNo: "20522046", storeId: "491", currency: "BHD", stores: 1, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "OM", locale: "om/en", query: "billy", itemNo: "20522046", storeId: "597", currency: "OMR", stores: 1, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "JO", locale: "jo/en", query: "billy", itemNo: "10495864", storeId: "237", currency: "JOD", stores: 1, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "EG", locale: "eg/en", query: "billy", itemNo: "10508625", storeId: "258", currency: "EGP", stores: 2, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "MA", locale: "ma/fr", query: "billy", itemNo: "20522046", storeId: "269", currency: "MAD", stores: 2, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
    { code: "IL", locale: "il/he", query: "billy", itemNo: "20522046", storeId: "531", currency: "ILS", stores: 5, foreignItem: "00263850", foreign: { inRange: false, errors: "" } },
  ];
  const products = [];
  const stockRows = [];
  let rpcId = 100;
  function call(name, args, timeout = 10000) {
    const id = rpcId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout: ${name} ${JSON.stringify(args)}`)), timeout);
      waitingCalls.set(id, (answer) => {
        clearTimeout(t);
        waitingCalls.delete(id);
        resolve(answer);
      });
      send({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    });
  }
  async function checkCountry(c) {
    const ofCountry = (r) => String(r.storeLabel).endsWith(`${c.code})`);

    const sp = await call("search_products", { query: c.query, countryCode: c.code }, 15000);
    if (sp.error) {
      console.log(`search_products[${c.code}] FAIL:`, JSON.stringify(sp.error));
    } else {
      const { unreadable, items } = JSON.parse(sp.result.content[0].text);
      products.push(...items);
      const item = items?.[0];
      const ok = item?.salesPrice?.currencyCode === c.currency && String(item?.pipUrl).includes(`/${c.locale}/`);
      console.log(`search_products[${c.code}] ${ok ? "OK" : "LOCALE_MISMATCH"} — name: ${item?.name} ${item?.typeName} price: ${item?.salesPrice?.amount} ${item?.salesPrice?.currencyCode}`);
      if (unreadable > 0) console.log(`search_products[${c.code}] FAIL: ${unreadable} of ${unreadable + items.length} products left out as unreadable`);
    }

    const cs = await call("check_store_stock", { itemNo: c.itemNo, storeId: c.storeId });
    if (cs.error) {
      console.log(`check_store_stock[${c.storeId}/${c.code}] FAIL:`, JSON.stringify(cs.error));
    } else {
      const d = JSON.parse(cs.result.content[0].text);
      const ok = ofCountry(d) && d.inRange === true;
      console.log(`check_store_stock[${c.storeId}/${c.code}] ${ok ? "OK" : "MISMATCH"} — label: ${d.storeLabel} qty: ${d.quantity} inRange: ${d.inRange} status: ${d.messageType}`);
    }

    const nr = await call("check_store_stock", { itemNo: c.foreignItem ?? "20522046", storeId: c.storeId });
    if (nr.error) {
      console.log(`check_store_stock[${c.storeId}/not-in-range] FAIL:`, JSON.stringify(nr.error));
    } else {
      const d = JSON.parse(nr.result.content[0].text);
      const errors = Array.isArray(d.errors) ? d.errors.map((e) => e.code).join(",") : "none";
      const ok = d.inRange === c.foreign.inRange && d.quantity === null && errors === c.foreign.errors;
      console.log(`check_store_stock[${c.storeId}/not-in-range] ${ok ? "OK" : "MISMATCH"} — inRange: ${d.inRange} qty: ${d.quantity} errors: ${errors || 0}`);
    }

    const cmp = await call("compare_store_stock", { itemNo: c.itemNo, countryCode: c.code }, 30000);
    if (cmp.error) {
      console.log(`compare_store_stock[countryCode=${c.code}] FAIL:`, JSON.stringify(cmp.error));
    } else {
      const d = JSON.parse(cmp.result.content[0].text);
      stockRows.push(...d);
      const ok = d.length === c.stores && d.every(ofCountry);
      console.log(`compare_store_stock[countryCode=${c.code}] ${ok ? "OK" : "MISMATCH"} — ${d.length} store(s): ${d.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}`);
    }

    const ls = await call("list_stores", { countryCode: c.code });
    if (ls.error) {
      console.log(`list_stores[${c.code}] FAIL:`, JSON.stringify(ls.error));
    } else {
      const d = JSON.parse(ls.result.content[0].text);
      console.log(`list_stores[${c.code}] ${d.stores?.length === c.stores ? "OK" : "MISMATCH"} — ${d.stores?.length} store(s)`);
    }

    const sh = await call("get_store_hours", { storeIds: [c.storeId], days: 14 }, 15000);
    if (sh.error || sh.result.isError) {
      console.log(`get_store_hours[${c.code}] FAIL:`, JSON.stringify(sh.error ?? sh.result.content[0].text));
    } else {
      const [s] = JSON.parse(sh.result.content[0].text).stores;
      const ok = s.address && s.localTime?.startsWith(s.days[0]?.date) && s.days.length === 14 && s.days.some((d) => d.open);
      console.log(`get_store_hours[${c.code}] ${ok ? "OK" : "MISMATCH"} — ${s.storeLabel}, ${s.localTime}: ${s.days.slice(0, 3).map((d) => `${d.day} ${d.open ? `${d.open}-${d.close}` : "closed"}${d.reason ? ` (${d.reason})` : ""}`).join(", ")}`);
    }
  }

  // A few countries at a time.
  const countriesLeft = [...COUNTRIES];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      for (let c; (c = countriesLeft.shift()); ) await checkCountry(c);
    })
  );

  // An answer may have null or [] in these fields, with no error. One that is empty in every row is one that IKEA renamed
  // or moved. restocks is not watched: IKEA rarely sends one (1 of 275 rows at five stores, 2026-12-22).
  for (const [name, rows, fields] of [
    ["product", products, ["designText", "measureText", "variants", "numberOfVariants", "ratingValue", "ratingCount", "imageUrl"]],
    ["variant", products.flatMap((p) => p.variants), ["designText", "measureText"]],
    ["stock row", stockRows, ["quantity", "messageType", "salesLocations"]],
    ["shelf", stockRows.flatMap((r) => r.salesLocations ?? []).filter((l) => l.type === "AISLE_AND_BIN"), ["area", "aisle", "bin"]],
  ]) {
    const filled = fields.map((f) => [f, rows.filter((r) => r[f] != null && r[f].length !== 0).length]);
    const ok = filled.every(([, n]) => n > 0);
    console.log(`optional fields[${name}] ${ok ? "OK" : "MISMATCH"} — filled in ${rows.length} rows: ${filled.map(([f, n]) => `${f} ${n}`).join(", ")}`);
  }

  // ── Kinds of price ──────────────────────────────────────────────────────────
  // An offer for members looks like any other price unless the server reads IKEA's tag, so compare with IKEA's own answer.
  const KNOWN_TAGS = ["NONE", "NEW_PRODUCT", "NEW_LOWER_PRICE", "DISCONTINUED_PRODUCT", "FAMILY_PRICE", "TIME_RESTRICTED_OFFER", "LOWER_CURRENT_REGULAR_PRICE_IN_STORE"];
  for (const [code, locale, query] of [["US", "us/en", "billy"], ["KR", "kr/ko", "billy"], ["SE", "se/sv", "kallax"], ["DK", "dk/da", "stol"]]) {
    const url = `https://sik.search.blue.cdtapps.com/${locale}/search-result-page?q=${encodeURIComponent(query)}&size=50`;
    const raw = (await (await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } })).json()).searchResultPage.products.main.items.flatMap((i) => i.product ?? []);
    const answer = await call("search_products", { query, countryCode: code, size: 50 }, 15000);
    const byItemNo = new Map((answer.error ? [] : JSON.parse(answer.result.content[0].text).items).map((i) => [i.itemNo, i.salesPrice]));
    const unknown = [...new Set(raw.map((p) => p.salesPrice.tag).filter((tag) => !KNOWN_TAGS.includes(tag)))];
    const family = raw.filter((p) => p.salesPrice.tag === "FAMILY_PRICE" && byItemNo.has(p.itemNo));
    const wrong = family.filter((p) => !(byItemNo.get(p.itemNo).membersOnly && byItemNo.get(p.itemNo).regularAmount > p.salesPrice.numeral));
    const ok = byItemNo.size > 0 && unknown.length === 0 && wrong.length === 0;
    console.log(`price kinds[${code}] ${ok ? "OK" : "MISMATCH"} — ${family.length} of ${byItemNo.size} prices are for members, without a regular price: ${wrong.map((p) => p.itemNo).join(", ") || "none"}, unknown tags: ${unknown.join(", ") || "none"}`);
  }

  // ── Search filters ──────────────────────────────────────────────────────────
  // IKEA answers a filter that it does not know as if it was not there, so check the products themselves.
  for (const [countryCode, storeId, query, minPrice, maxPrice] of [["US", "399", "desk", 50, 150], ["KR", "522", "책상", 50000, 150000]]) {
    const answer = await call("search_products", { query, countryCode, storeId, minPrice, maxPrice, sortBy: "lowestPrice", size: 20 }, 15000);
    const found = answer.error || answer.result.isError ? [] : JSON.parse(answer.result.content[0].text).items;
    const prices = found.map((i) => i.salesPrice.amount);
    const inRange = prices.every((p, i) => p >= minPrice && p <= maxPrice && (i === 0 || prices[i - 1] <= p));
    const stock = found.length > 0 ? await call("check_multi_item_stock", { storeId, itemNos: found.map((i) => i.itemNo) }, 15000) : undefined;
    const inStock = stock === undefined || stock.error || stock.result.isError ? 0 : JSON.parse(stock.result.content[0].text).filter((r) => r.quantity > 0).length;
    // A store can sell its last one between the two answers.
    const ok = found.length > 0 && inRange && inStock >= found.length * 0.9;
    console.log(`search filters[${storeId}/${countryCode}] ${ok ? "OK" : "MISMATCH"} — ${found.length} products from ${prices[0]} to ${prices.at(-1)}, in stock: ${inStock}`);
  }

  // ── Delivery ────────────────────────────────────────────────────────────────
  // The white BILLY, and a number that IKEA does not have.
  const delivery = await call("check_delivery", { itemNos: ["20522046", "99999999"], countryCode: "US" });
  const [billy, madeUp] = delivery.error || delivery.result.isError ? [] : JSON.parse(delivery.result.content[0].text).items;
  const deliveryOk = billy?.sold === true && typeof billy.homeDelivery === "boolean" && typeof billy.clickCollect === "boolean" && madeUp?.sold === false;
  console.log(`check_delivery[US] ${deliveryOk ? "OK" : "MISMATCH"} — ${JSON.stringify([billy, madeUp])}`);

  // ── Sets ────────────────────────────────────────────────────────────────────
  // IKEA puts the places of a set's parts elsewhere than the place of a single item. About half of the furniture is sets.
  for (const [locale, storeId, query] of [["us/en", "399", "bed"], ["de/de", "421", "Bett"]]) {
    const url = `https://sik.search.blue.cdtapps.com/${locale}/search-result-page?q=${query}&size=50`;
    const raw = (await (await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } })).json()).searchResultPage.products.main.items.flatMap((i) => i.product ?? []);
    const itemNos = raw.filter((p) => p.itemType === "SPR").slice(0, 20).map((p) => p.itemNo);
    const answer = await call("check_multi_item_stock", { storeId, itemNos }, 15000);
    const sold = (answer.error || answer.result.isError ? [] : JSON.parse(answer.result.content[0].text)).filter((r) => r.inRange);
    const withPlaces = sold.filter((r) => r.parts?.some((p) => p.salesLocations.length > 0));
    console.log(`sets[${storeId}] ${withPlaces.length > 0 ? "OK" : "MISMATCH"} — places of the parts for ${withPlaces.length} of ${sold.length} sets sold there`);
  }

  // ── Distance search ─────────────────────────────────────────────────────────
  send({ jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "find_nearby_stores", arguments: { latitude: 43.65, longitude: -79.38, maxResults: 3 } } });
  const near = await readNext(10000);
  if (near.error) {
    console.log("find_nearby_stores[Toronto] FAIL:", JSON.stringify(near.error));
  } else {
    const d = JSON.parse(near.result.content[0].text);
    const ok = d.stores?.length === 3 && d.stores.every((s) => s.countryCode === "CA") && d.stores[0].distanceKm < 30;
    console.log(`find_nearby_stores[Toronto] ${ok ? "OK" : "MISMATCH"} — ${d.stores?.map((s) => `${s.storeId}(${s.distanceKm} km)`).join(", ")}`);
  }

  send({ jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "find_best_store_for_item", arguments: { itemNo: "20522046", near: { latitude: 43.65, longitude: -79.38 }, nearestStores: 4 } } });
  const bestNear = await readNext(30000);
  if (bestNear.error || bestNear.result?.isError) {
    console.log("find_best_store_for_item[near Toronto] FAIL:", JSON.stringify(bestNear.error ?? bestNear.result.content[0].text));
  } else {
    const d = JSON.parse(bestNear.result.content[0].text);
    const ok = rankingOk(d, 4) && [...d.stores, ...d.leftOut].every((r) => typeof r.distanceKm === "number" && String(r.storeLabel).endsWith("CA)"));
    console.log(`find_best_store_for_item[near Toronto] ${ok ? "OK" : "MISMATCH"} — ${d.stores?.length} result(s): ${d.stores?.map((r) => `${r.storeId}(${r.quantity}, ${r.distanceKm} km)`).join(", ")}, left out: ${leftOutText(d)}`);
  }

  // search_products lists a product's other colors: in Germany the white BILLY 00263850 is a variant of another color.
  const white = await call("search_products", { query: "BILLY Bücherregal weiß", countryCode: "DE" }, 15000);
  const whiteItems = white.error ? [] : JSON.parse(white.result.content[0].text).items ?? [];
  const holder = whiteItems.find((i) => i.itemNo === "00263850" || i.variants?.some((v) => v.itemNo === "00263850"));
  console.log(`search_products[DE variants] ${holder ? "OK" : "MISMATCH"} — 00263850 ${holder ? `under ${holder.itemNo}` : "not found"}`);

  // check_store_stock — where in the store, and when more arrives (256 Etobicoke, ON, CA)
  send({ jsonrpc: "2.0", id: 23, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "256" } } });
  const csWhere = await readNext(10000);
  if (csWhere.error || csWhere.result?.isError) {
    console.log("check_store_stock[256/where] FAIL:", JSON.stringify(csWhere.error ?? csWhere.result.content[0].text));
  } else {
    const d = JSON.parse(csWhere.result.content[0].text);
    const ok = Array.isArray(d.restocks) && Array.isArray(d.salesLocations);
    const where = d.salesLocations?.map((l) => (l.aisle ? `aisle ${l.aisle} bin ${l.bin}` : l.area)).join(", ");
    console.log(`check_store_stock[256/where] ${ok ? "OK" : "MISMATCH"} — at: ${where || "none"}, restocks: ${d.restocks?.length}`);
  }
} catch (e) {
  failed = true;
  console.error("ERROR:", e.message);
} finally {
  server.kill();
  process.exit(failed ? 1 : 0);
}
