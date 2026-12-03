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
  if (/\b(FAIL|MISMATCH|LOCALE_MISMATCH)\b/.test(args.join(" "))) failed = true;
  log(...args);
};

let lines = [];
let _buf = "";
server.stdout.on("data", (d) => {
  _buf += d.toString();
  let idx;
  while ((idx = _buf.indexOf("\n")) !== -1) {
    const line = _buf.slice(0, idx);
    _buf = _buf.slice(idx + 1);
    if (line.trim()) lines.push(line);
  }
});
server.stderr.on("data", (d) => process.stderr.write(d));

function send(msg) {
  server.stdin.write(JSON.stringify(msg) + "\n");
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
    console.log(`check_store_stock[999] ${code === 405 ? "OK (405 as expected)" : "UNEXPECTED — code: " + code}`);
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
    console.log(`find_best_store_for_item OK — ${d.length} result(s), top: storeId=${d[0]?.storeId} qty=${d[0]?.quantity}`);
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
    const shapeOk = Array.isArray(d) && d.every((r) => typeof r.storeId === "string" && typeof r.storeLabel === "string" && (r.quantity === null || typeof r.quantity === "number"));
    console.log(`find_best_store_for_item[mixed] ${shapeOk ? "OK" : "SHAPE_MISMATCH"} — ${d.length} result(s): ${d.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}`);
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
    const shapeOk2 = Array.isArray(d) && d.every((r) => typeof r.storeId === "string" && typeof r.storeLabel === "string" && (r.quantity === null || typeof r.quantity === "number"));
    console.log(`find_best_store_for_item[countryCode=CA] ${shapeOk2 ? "OK" : "SHAPE_MISMATCH"} — ${d.length} result(s): ${d.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}`);
  }

  // ── Norway ──────────────────────────────────────────────────────────────────
  // search_products — countryCode NO, langCode defaults to "no", prices in NOK
  send({ jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "search_products", arguments: { query: "billy", countryCode: "NO", size: 1 } } });
  const spNO = await readNext(15000);
  if (spNO.error) {
    console.log("search_products[NO] FAIL:", JSON.stringify(spNO.error));
  } else {
    const d = JSON.parse(spNO.result.content[0].text);
    const item = d.items?.[0];
    const ok = item?.salesPrice?.currencyCode === "NOK" && String(item?.pipUrl).includes("/no/no/");
    console.log(`search_products[NO] ${ok ? "OK" : "LOCALE_MISMATCH"} — name: ${item?.name} ${item?.typeName} price: ${item?.salesPrice?.amount} ${item?.salesPrice?.currencyCode}`);
  }

  // check_store_stock — Norwegian store 095 Furuset, Norwegian BILLY item
  send({ jsonrpc: "2.0", id: 17, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "00263850", storeId: "095" } } });
  const csNO = await readNext(10000);
  if (csNO.error) {
    console.log("check_store_stock[095/NO] FAIL:", JSON.stringify(csNO.error));
  } else {
    const d = JSON.parse(csNO.result.content[0].text);
    const ok = String(d.storeLabel).endsWith("NO)") && d.inRange === true;
    console.log(`check_store_stock[095/NO] ${ok ? "OK" : "MISMATCH"} — label: ${d.storeLabel} qty: ${d.quantity} inRange: ${d.inRange} status: ${d.messageType}`);
  }

  // check_store_stock — US-only item at a Norwegian store → inRange false, no error
  send({ jsonrpc: "2.0", id: 18, method: "tools/call", params: { name: "check_store_stock", arguments: { itemNo: "20522046", storeId: "095" } } });
  const csNotInRange = await readNext(10000);
  if (csNotInRange.error) {
    console.log("check_store_stock[095/not-in-range] FAIL:", JSON.stringify(csNotInRange.error));
  } else {
    const d = JSON.parse(csNotInRange.result.content[0].text);
    const ok = d.inRange === false && d.quantity === null && Array.isArray(d.errors) && d.errors.length === 0;
    console.log(`check_store_stock[095/not-in-range] ${ok ? "OK" : "MISMATCH"} — inRange: ${d.inRange} qty: ${d.quantity} errors: ${d.errors?.length}`);
  }

  // compare_store_stock — countryCode NO (no storeIds) → seven Norwegian rows
  send({ jsonrpc: "2.0", id: 19, method: "tools/call", params: { name: "compare_store_stock", arguments: { itemNo: "00263850", countryCode: "NO" } } });
  const cmpNO = await readNext(30000);
  if (cmpNO.error) {
    console.log("compare_store_stock[countryCode=NO] FAIL:", JSON.stringify(cmpNO.error));
  } else {
    const d = JSON.parse(cmpNO.result.content[0].text);
    const ok = d.length === 7 && d.every((r) => String(r.storeLabel).endsWith("NO)"));
    console.log(`compare_store_stock[countryCode=NO] ${ok ? "OK" : "MISMATCH"} — ${d.length} store(s): ${d.map((r) => `${r.storeId}(${r.quantity})`).join(", ")}`);
  }

  // list_stores — countryCode NO
  send({ jsonrpc: "2.0", id: 20, method: "tools/call", params: { name: "list_stores", arguments: { countryCode: "NO" } } });
  const lsNO = await readNext(10000);
  if (lsNO.error) {
    console.log("list_stores[NO] FAIL:", JSON.stringify(lsNO.error));
  } else {
    const d = JSON.parse(lsNO.result.content[0].text);
    console.log(`list_stores[NO] ${d.stores?.length === 7 ? "OK" : "MISMATCH"} — ${d.stores?.length} store(s)`);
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
    const ok = d.every((r) => typeof r.distanceKm === "number" && String(r.storeLabel).endsWith("CA)"));
    console.log(`find_best_store_for_item[near Toronto] ${ok ? "OK" : "MISMATCH"} — ${d.length} result(s): ${d.map((r) => `${r.storeId}(${r.quantity}, ${r.distanceKm} km)`).join(", ")}`);
  }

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
