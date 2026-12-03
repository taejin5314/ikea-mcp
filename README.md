# ikea-mcp

[![npm](https://img.shields.io/npm/v/ikea-mcp)](https://www.npmjs.com/package/ikea-mcp)
[![node](https://img.shields.io/node/v/ikea-mcp)](package.json)
[![license](https://img.shields.io/npm/l/ikea-mcp)](LICENSE)
[![CI](https://github.com/taejin5314/ikea-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/taejin5314/ikea-mcp/actions/workflows/ci.yml)
[![Live smoke](https://github.com/taejin5314/ikea-mcp/actions/workflows/live-smoke.yml/badge.svg)](https://github.com/taejin5314/ikea-mcp/actions/workflows/live-smoke.yml)

ikea-mcp is an MCP server that lets an AI assistant search IKEA products and check live in-store stock in the US,
the UK, Australia and the other countries under [Supported countries](#supported-countries). Before a trip, you want
to know which nearby store has an item, or every item on your list. With ikea-mcp, you ask your assistant once
instead of checking store by store. It is for people who plan an IKEA trip with Claude or another MCP client, and for
developers who want a small, tested MCP server to read or host.

Read-only, no account or API key needed, runs with one `npx` command.

<img src="docs/demo.svg" alt="A Claude Code session. The prompt asks which IKEA store near Toronto has the white BILLY bookcase in stock and where in the store to find it. Claude calls search_products, find_nearby_stores, find_best_store_for_item and check_store_stock twice. It answers that the Etobicoke store has 63 in aisle 38, bin 00, and names three other stores that have it." width="860">

A replay of a real Claude Code session with ikea-mcp 1.12.0 on 3 December 2026. The answer is unedited, each tool
result is cut to one line, as is a long call, and the real run took 8.6 seconds.

## What you can do

Ask your assistant in plain language. ikea-mcp gives it these abilities:

- Search IKEA products by keyword, with price, rating, color and size, in each country's language and currency
  (`search_products`).
- Check the live stock of an item at one store (`check_store_stock`), or of several items at once
  (`check_multi_item_stock`).
- Find the nearest stores that have an item (`find_best_store_for_item` with `near`, and `maxDistanceKm` to set a
  radius).
- Find the store that can fill a whole shopping list, or most of it (`find_best_store_for_cart`).
- Compare the stock of an item across every store in a country (`compare_store_stock` with `countryCode`).
- Tell where in the store to pick an item up, by aisle and bin or by department, and when IKEA expects more
  (`salesLocations` and `restocks` in the stock results).
- Run the server locally over stdio, or host it over Streamable HTTP for remote clients (see [Transports](#transports)).

## Get started

You add ikea-mcp to your MCP client and ask it a stock question. The first start downloads the package with `npx`, so
it is slower than later starts.

1. Install Node.js 20 or later. Run `node --version`. You should see `v20` or a higher version.
2. Add the server to your MCP client.

   - **Claude Code.** Run `claude mcp add ikea-mcp -- npx -y ikea-mcp`. Then run `claude mcp list`. You should see
     `ikea-mcp: npx -y ikea-mcp - ✔ Connected`.
   - **Claude Desktop.** Open the Claude menu and choose **Settings**, then **Developer**, then **Edit Config**.
     Add the JSON below to the file, then quit Claude Desktop completely and start it again. The file is
     `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS and
     `%APPDATA%\Claude\claude_desktop_config.json` on Windows.
   - **Other MCP clients.** Use the same `command` and `args` in the client's MCP server settings. The server talks
     MCP over stdio.

   ```json
   {
     "mcpServers": {
       "ikea-mcp": {
         "command": "npx",
         "args": ["-y", "ikea-mcp"]
       }
     }
   }
   ```

3. Ask your assistant a question, such as the one in the demo:

   > Which IKEA store near Toronto has the white BILLY bookcase in stock, and where in the store do I find it?

   Your client may ask you to allow each ikea-mcp tool the first time. The assistant then calls the tools and answers
   with the stores near Toronto that have the bookcase, how many each one has, and the aisle and bin where it is.

## Example

This is the session in the demo, captured on 3 December 2026 with Claude Code 2.1.335, `claude-sonnet-5-5` and
ikea-mcp 1.12.0 (`npx -y ikea-mcp@1.12.0`). The session was asked for a short answer. It ran with
`--append-system-prompt "Answer in English, in at most six short lines."`. Stock numbers change, so the same prompt
today gives different counts.

The prompt:

> Which IKEA store near Toronto has the white BILLY bookcase in stock, and where in the store do I find it?

The assistant made five ikea-mcp calls, in this order:

1. `search_products` `{"query":"BILLY bookcase white","countryCode":"CA"}`
2. `find_nearby_stores` `{"latitude":43.65,"longitude":-79.38,"countryCode":"CA"}`
3. `find_best_store_for_item` `{"itemNo":"20522046","near":{"latitude":43.65,"longitude":-79.38},"nearestStores":5,"maxResults":5}`
4. `check_store_stock` `{"itemNo":"20522046","storeId":"256","countryCode":"CA"}`
5. `check_store_stock` `{"itemNo":"20522046","storeId":"659","countryCode":"CA"}`

The answer, unedited:

> **Best bet: IKEA Etobicoke**, about 13 km from downtown. It has 63 of the white BILLY bookcase (80x28x202 cm, item 20522046, C$90) in stock.
>
> - **Where to find it:** Self-serve furniture area, **aisle 38, bin 00**.
> - **Other stores with stock:** North York has 27, Vaughan 33 and Burlington 66.
> - **Downtown Toronto:** the small downtown store doesn't carry it for cash-and-carry.
> - **Other sizes:** I checked only the standard 80 cm wide, 202 cm tall model. For the 40 cm, 106 cm or other white BILLY variants, I can check those too.
>
> Stock counts change during the day, so confirm on the IKEA site before you drive out.

The full tool results are in [`docs/demo/session.json`](docs/demo/session.json).

## Use cases

Each use case below names a situation, a prompt you could type, and the tools it uses.

- **Plan a trip for one item.** "I want two white KALLAX shelf units. Which store near Seattle has at least 2?" uses
  `search_products`, then `find_best_store_for_item` with `near` and `minQuantity`.
- **Make one trip for a whole list.** "I need two BILLY bookcases, a POÄNG armchair and a LACK side table. Which store
  near Calgary has all of them?" uses `search_products`, then `find_best_store_for_cart` with `near`.
- **Find the shelf before you go.** "Where in the Etobicoke store is the white BILLY bookcase, and when do they get
  more?" uses `check_store_stock`. Its `salesLocations` name the aisle and bin, and its `restocks` list the
  deliveries IKEA plans for that store.
- **Find a scarce item anywhere in a country.** "Which IKEA stores in Norway have the KLIPPAN sofa in stock?" uses
  `search_products`, then `compare_store_stock` with `countryCode`.
- **Serve a team or a remote agent, or learn from the code.** Host the server over HTTP with an `API_KEY` (see
  [Deploy](#deploy-http-transport)) and point remote clients at `/mcp`. To read it as a small reference MCP server,
  start with [How it is built](#how-it-is-built).

## What it answers

These are real responses from ikea-mcp 1.12.0 against the live IKEA API, captured on 3 December 2026.

`search_products` `{ "query": "BILLY bookcase", "countryCode": "CA", "size": 3 }`. `designText` and `measureText` tell
the two white BILLY sizes apart.

```json
{
  "total": 120,
  "items": [
    {
      "itemNo": "20522046",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 90, "currencyCode": "CAD" },
      "pipUrl": "https://www.ikea.com/ca/en/p/billy-bookcase-white-20522046/",
      "designText": "white",
      "measureText": "80x28x202 cm (31 1/2x11x79 1/2 \")",
      "ratingValue": 4.5,
      "ratingCount": 2152
    },
    {
      "itemNo": "50522040",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 70, "currencyCode": "CAD" },
      "pipUrl": "https://www.ikea.com/ca/en/p/billy-bookcase-white-50522040/",
      "designText": "white",
      "measureText": "40x28x202 cm (15 3/4x11x79 1/2 \")",
      "ratingValue": 4.7,
      "ratingCount": 1711
    }
  ]
}
```

`find_best_store_for_item` `{ "itemNo": "20522046", "countryCode": "CA", "maxResults": 3 }`

```json
[
  { "storeId": "003", "storeLabel": "003 (Richmond, BC, CA)", "quantity": 224, "messageType": "HIGH_IN_STOCK" },
  { "storeId": "040", "storeLabel": "040 (Burlington, ON, CA)", "quantity": 66, "messageType": "HIGH_IN_STOCK" },
  { "storeId": "256", "storeLabel": "256 (Etobicoke, ON, CA)", "quantity": 63, "messageType": "HIGH_IN_STOCK" }
]
```

`find_best_store_for_cart` with the two BILLY sizes, ranked by how much of the cart each store can fill:
`{ "items": [{ "itemNo": "20522046", "quantity": 2 }, { "itemNo": "50522040", "quantity": 1 }], "countryCode": "CA", "maxResults": 2 }`

```json
[
  {
    "storeId": "003",
    "storeLabel": "003 (Richmond, BC, CA)",
    "allSufficient": true,
    "fulfilledCount": 2,
    "totalCount": 2,
    "items": [
      { "itemNo": "20522046", "quantity": 2, "inStock": 224, "sufficient": true },
      { "itemNo": "50522040", "quantity": 1, "inStock": 1, "sufficient": true }
    ]
  }
]
```

`check_store_stock` `{ "itemNo": "20522046", "storeId": "256" }`. `salesLocations` names the shelf in the Etobicoke
store.

```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "availableForCashCarry": true,
  "inRange": true,
  "quantity": 63,
  "messageType": "HIGH_IN_STOCK",
  "eligibleForStockNotification": false,
  "restocks": [],
  "salesLocations": [
    { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "00" }
  ],
  "errors": []
}
```

The search sample shows two of three items and leaves out `imageUrl`. The `find_best_store_for_item` sample leaves
out `availableForCashCarry`. The cart sample shows one of two stores. The `check_store_stock` sample is complete.

## Tools

| Tool                       | What it does                                                           |
| -------------------------- | ---------------------------------------------------------------------- |
| `search_products`          | Search IKEA products by keyword                                        |
| `get_product_details`      | Get details for a single product by item number                        |
| `list_stores`              | List known store IDs and labels, optionally filtered by country        |
| `find_nearby_stores`       | Find the stores closest to a place, with the distance in km            |
| `check_store_stock`        | Check cash-and-carry stock at one store                                |
| `check_multi_item_stock`   | Check stock for multiple items at one store                            |
| `compare_store_stock`      | Compare stock across explicit stores or a whole country                |
| `find_best_store_for_item` | Rank stores by in-stock quantity, or the nearest stores that have it   |
| `check_cart_availability`  | Check whether every item in a shopping list is available at one store  |
| `find_best_store_for_cart` | Rank stores by how much of a multi-item cart they can fill             |

## Finding stores by place

Nobody knows IKEA store IDs, so the ranking tools take a place. Pass `near` with the latitude and longitude of the
user's city (an assistant can supply an approximate city-centre coordinate) and they search only the closest stores
and answer nearest first:

`find_best_store_for_item` `{ "itemNo": "20522046", "near": { "latitude": 43.65, "longitude": -79.38 } }`

```json
[
  { "storeId": "256", "storeLabel": "256 (Etobicoke, ON, CA)", "quantity": 63, "messageType": "HIGH_IN_STOCK", "distanceKm": 12.9 },
  { "storeId": "149", "storeLabel": "149 (North York, ON, CA)", "quantity": 27, "messageType": "HIGH_IN_STOCK", "distanceKm": 13.1 },
  { "storeId": "372", "storeLabel": "372 (Vaughan, ON, CA)", "quantity": 33, "messageType": "HIGH_IN_STOCK", "distanceKm": 19.5 }
]
```

Captured with ikea-mcp 1.12.0 against the live API on 3 December 2026. The sample leaves out `availableForCashCarry`.

- `near` searches the 5 closest stores by default; set `nearestStores` (1–20) to widen it. Add `countryCode` to stay
  inside one country near a border.
- `maxDistanceKm` (a number greater than 0), used together with `near`, leaves out stores farther than that
  straight-line distance, as in `{ "itemNo": "20522046", "near": { "latitude": 43.65, "longitude": -79.38 }, "maxDistanceKm": 100 }`.
  If no store is within it the tools return `[]` and send no request to IKEA. It is ignored when explicit `storeIds`
  are given; without `near` and without `storeIds` the call is rejected with `maxDistanceKm needs near`.
- Which stores are searched: explicit `storeIds`, else the stores closest to `near`, else every store in
  `countryCode`, else the whole catalog.
- `find_nearby_stores` returns just the stores and distances, without a stock lookup.
- Distances are straight-line. Coordinates come from IKEA's public store lists and are generated by
  `scripts/update-store-coordinates.mjs`; a store without a known coordinate is left out of distance searches.

## How it is built

- **Two transports from one server.** stdio for local clients and stateless Streamable HTTP for remote ones, with
  optional `x-api-key` auth on `/mcp` and an open `/health` endpoint.
- **Fan-out with limits.** A country-wide query asks every store in parallel, capped at 10 concurrent requests,
  with one retry on 5xx, 429 or network errors and `Retry-After` respected.
- **Errors that mean something.** A 404 is "not stocked here", a 405 is "not a valid store" and `inRange: false`
  is "not sold in this market"; each comes back as data on the row instead of failing the whole call, so an
  assistant can explain a partial answer.
- **Failures the assistant can read.** Invalid arguments and upstream failures come back as tool results marked
  `isError`, naming the field to fix, instead of protocol errors a client may hide. Every request to IKEA times out
  after 10 seconds.
- **A changed IKEA response is an error, not an empty answer.** The stock response is checked against a zod schema
  where it enters the server. When IKEA renames or moves a field the server reads, the call fails with an error that
  names the field, instead of answering `quantity: null`. The search response is checked the same way, so a renamed
  product field fails `search_products` and `get_product_details` with an error that names it, instead of answering
  an `undefined` price or name.
- **Declared read-only.** Every tool carries MCP annotations (`readOnlyHint`, a title), so clients know they
  change nothing.
- **Watched daily.** A scheduled job runs the smoke test against the live API and opens an issue when IKEA changes
  something. A weekly job compares the store catalog with IKEA's own store lists and opens an issue when a store
  opens or closes.
- **Forgiving input.** Item numbers are accepted as `20522046`, `005.221.32` or `5-221-32` and normalised.
- **Small surface.** Two runtime dependencies (the MCP SDK and zod), inputs validated with zod schemas, unit tests
  on the logic and smoke tests over both transports against the live API.

## Limitations

- Uses unofficial public IKEA APIs: no SLA, and it may break without notice.
- Only the countries under [Supported countries](#supported-countries), with 129 stores in all: every store and
  small-format store IKEA lists as selling cash-and-carry in those countries.
  Plan-and-order points are excluded because they carry no stock.
- Cash-and-carry availability only: click-and-collect and home delivery are not exposed.
- Read-only: no cart, order or account operations.
- `search_products` returns at most `size` items, and `size` is at most 50. The tool drops the entries in IKEA's
  results that are not products, so it can return fewer. On 3 December 2026, `size: 50` returned 48 items for each of
  three queries. `total` is IKEA's count of all matching products.
- The HTTP transport is open by default. Set the `API_KEY` environment variable to require an `x-api-key` header
  on `/mcp`.

## Tool reference

### `search_products`

Search IKEA products by keyword. Each item has its color in `designText` and its size in `measureText`, so a model
can tell variants apart. `measureText` is an empty string when IKEA sends no size for the product. On 3 December 2026
that was 46 of the 48 results for `chair`. Either field is `null` when IKEA leaves it out.

**Input**
| param | type | default | required |
|---|---|---|---|
| `query` | string (at least 1 character) | — | yes |
| `countryCode` | string (2 letters) | `"US"` | no |
| `langCode` | string (2 letters) | country default: `"en"` for US/CA/GB/IE/AU, `"no"` for NO, `"ko"` for KR | no |
| `size` | integer (1 to 50) | `10` | no |

**Output** for `{ "query": "BILLY bookcase", "size": 1 }`
```json
{
  "total": 285,
  "items": [
    {
      "itemNo": "20522046",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 65, "currencyCode": "USD" },
      "pipUrl": "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
      "designText": "white",
      "measureText": "31 1/2x11x79 1/2 \"",
      "ratingValue": 4.5,
      "ratingCount": 2152,
      "imageUrl": "https://www.ikea.com/us/en/images/products/billy-bookcase-white__1590272_pe1038911_s5.jpg"
    }
  ]
}
```

`ratingValue` and `ratingCount` are `null` when IKEA sends no rating for the product.

---

### `get_product_details`

Get details for a single IKEA product by item number.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `countryCode` | string (2 letters) | `"US"` | no |
| `langCode` | string (2 letters) | country default: `"en"` for US/CA/GB/IE/AU, `"no"` for NO, `"ko"` for KR | no |

**Output** for `{ "itemNo": "20522046" }`
```json
{
  "itemNo": "20522046",
  "name": "BILLY",
  "typeName": "Bookcase",
  "salesPrice": { "amount": 65, "currencyCode": "USD" },
  "pipUrl": "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
  "designText": "white",
  "measureText": "31 1/2x11x79 1/2 \"",
  "ratingValue": 4.5,
  "ratingCount": 2152,
  "imageUrl": "https://www.ikea.com/us/en/images/products/billy-bookcase-white__1590272_pe1038911_s5.jpg"
}
```

> `shortDescription` and `materials` are not available from the underlying API.

---

### `list_stores`

List the stores in the catalog, with their IDs and labels.

**Input**
| param | type | default | required |
|---|---|---|---|
| `countryCode` | `"US"` \| `"CA"` \| `"NO"` \| `"KR"` \| `"GB"` \| `"IE"` \| `"AU"` | — | no |

Without `countryCode`, the tool lists all 129 stores.

**Output** for `{ "countryCode": "NO" }`, shortened to two of the eight stores
```json
{
  "stores": [
    { "storeId": "007", "storeLabel": "007 (Sørlandet, Kristiansand, NO)", "countryCode": "NO" },
    { "storeId": "091", "storeLabel": "091 (Slependen, Asker, NO)", "countryCode": "NO" }
  ]
}
```

---

### `find_nearby_stores`

Find the stores closest to a place, nearest first, with the straight-line distance in km. The tool sends no request
to IKEA. See [Finding stores by place](#finding-stores-by-place).

**Input**
| param | type | default | required |
|---|---|---|---|
| `latitude` | number (-90 to 90) | — | yes |
| `longitude` | number (-180 to 180) | — | yes |
| `countryCode` | `"US"` \| `"CA"` \| `"NO"` \| `"KR"` \| `"GB"` \| `"IE"` \| `"AU"` | — | no |
| `maxResults` | integer (1 to 20) | `5` | no |
| `maxDistanceKm` | number (> 0) | — | no |

**Output** for `{ "latitude": 43.65, "longitude": -79.38, "maxResults": 3 }`
```json
{
  "stores": [
    { "storeId": "659", "storeLabel": "659 (Toronto Downtown, ON, CA)", "countryCode": "CA", "distanceKm": 1.1 },
    { "storeId": "256", "storeLabel": "256 (Etobicoke, ON, CA)", "countryCode": "CA", "distanceKm": 12.9 },
    { "storeId": "149", "storeLabel": "149 (North York, ON, CA)", "countryCode": "CA", "distanceKm": 13.1 }
  ]
}
```

---

### `check_store_stock`

Check stock at a single IKEA store.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeId` | string | — | yes |
| `countryCode` | string (2 letters) | `"US"` | no |

`countryCode` is accepted and has no effect on the stock lookup. The store ID decides the market. On 3 December 2026,
item `20522046` at store `256` returned the same row with `countryCode` `"US"`, `"CA"` and left out.

**Output** for `{ "itemNo": "20522046", "storeId": "256" }`
```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "availableForCashCarry": true,
  "inRange": true,
  "quantity": 63,
  "messageType": "HIGH_IN_STOCK",
  "eligibleForStockNotification": false,
  "restocks": [],
  "salesLocations": [
    { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "00" }
  ],
  "errors": []
}
```

When the store does not stock the item, as for `{ "itemNo": "89268919", "storeId": "256" }`:
```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "availableForCashCarry": false,
  "inRange": null,
  "quantity": null,
  "messageType": null,
  "eligibleForStockNotification": null,
  "restocks": [],
  "salesLocations": [],
  "errors": [
    {
      "code": 404,
      "details": { "classUnitCode": "256", "classUnitType": "STO", "itemNo": "89268919" },
      "message": "Not found",
      "meaning": "item not stocked at this store"
    }
  ]
}
```

`inRange: false` with an empty `errors` array means the item is not sold at that store or in that country's market (for example a US item number checked against a Norwegian store). In South Korea and Australia the stock API answers such an item with a 404 error, `"meaning": "item not stocked at this store"`, instead. Search with the matching `countryCode` to get a local item number.

`restocks` lists the deliveries IKEA plans for the item at this store. Each entry has `earliestDate`, `latestDate`, `quantity` and `reliability`, as IKEA sends them. IKEA usually sends none for an item in stock. A date can be in the past and a quantity can be 0, so treat the list as IKEA's plan, not a promise.

`salesLocations` says where in the store to pick the item up, in IKEA's order. With `type: "AISLE_AND_BIN"`, `aisle` and `bin` name the shelf in the self-serve area. With `type: "DEPARTMENT"`, the item is in a department of the market hall or the showroom, and `aisle` and `bin` are `null`. With `type: "CONTACT_STAFF"`, IKEA names no place and the shopper asks the staff, so `area`, `aisle` and `bin` are `null`. `area` is the department name, or the division name when there is no department. `division` is IKEA's code for the part of the store: `SELF_SERVE`, `MARKET_HALL`, `SHOWROOM`, `WAREHOUSE` or `OTHER` were seen in December 2026.

Both keys are `[]` when IKEA sends nothing, on error rows, and on `inRange: false` rows.

---

### `compare_store_stock`

Compare stock for one item across multiple stores. Provide explicit `storeIds`, or use `countryCode` to expand to all catalog stores for that country. At least one of `storeIds` or `countryCode` is required.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeIds` | string[] (2 to 10) | — | one of `storeIds`/`countryCode` |
| `countryCode` | `"US"` \| `"CA"` \| `"NO"` \| `"KR"` \| `"GB"` \| `"IE"` \| `"AU"` | — | one of `storeIds`/`countryCode` |
| `sortBy` | `"quantity"` \| `"storeId"` | — | no |

`storeIds` takes precedence. If both are given, `countryCode` has no effect, because each stock lookup goes to one
store by its ID and the store ID decides the market.
`sortBy: "quantity"` sorts descending, null quantities last, `storeId` as tie-breaker. `sortBy: "storeId"` sorts ascending. Omitting `sortBy` preserves input order.

**Examples**
```json
{ "itemNo": "20522046", "storeIds": ["399", "026", "921"] }
```
```json
{ "itemNo": "20522046", "countryCode": "CA" }
```

**Output** is an array with one row per store. Each row has the keys of the [`check_store_stock`](#check_store_stock)
output.

**Detecting partial failures:** rows with `errors` containing any code other than `404` indicate a store-level or API failure (e.g. `405` = invalid store ID). Rows with only `404` errors mean the item is simply not stocked at that store — this is expected, not a failure.

---

### `check_multi_item_stock`

Check cash-and-carry stock for multiple items at a single store in one call.

**Input**
| param | type | default | required |
|---|---|---|---|
| `storeId` | string | — | yes |
| `itemNos` | string[] (min 1, max 20) | — | yes |

**Output** for `{ "storeId": "256", "itemNos": ["20522046", "40595942"] }`, one entry per item in the order of
`itemNos`:

```json
[
  {
    "itemNo": "20522046",
    "storeId": "256",
    "storeLabel": "256 (Etobicoke, ON, CA)",
    "availableForCashCarry": true,
    "inRange": true,
    "quantity": 63,
    "messageType": "HIGH_IN_STOCK",
    "eligibleForStockNotification": false,
    "restocks": [],
    "salesLocations": [
      { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "00" }
    ],
    "errors": []
  },
  {
    "itemNo": "40595942",
    "storeId": "256",
    "storeLabel": "256 (Etobicoke, ON, CA)",
    "availableForCashCarry": true,
    "inRange": true,
    "quantity": 1,
    "messageType": "LOW_IN_STOCK",
    "eligibleForStockNotification": false,
    "restocks": [{ "earliestDate": "2026-12-03", "latestDate": "2026-12-03", "quantity": 10, "reliability": "HIGH" }],
    "salesLocations": [
      { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "40" }
    ],
    "errors": []
  }
]
```

Items not stocked at that store appear with `availableForCashCarry: false`, `quantity: null`, and a 404 error entry. An invalid `storeId` (405) returns that error on every entry. `restocks` and `salesLocations` mean the same as in [`check_store_stock`](#check_store_stock), for each item.

---

### `find_best_store_for_item`

Find stores with the highest in-stock quantity for an item. Queries stores in parallel, excludes invalid stores (405), out-of-stock stores (404), and stores with unknown quantity. Results are sorted by quantity, highest first, with ties broken by `storeId`. With `near`, the closest store comes first.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeIds` | string[] | all known stores | no |
| `maxResults` | integer (1 to 50) | `3` | no |
| `countryCode` | `"US"` \| `"CA"` \| `"NO"` \| `"KR"` \| `"GB"` \| `"IE"` \| `"AU"` | — | no |
| `near` | `{ latitude, longitude }` (numbers) | — | no |
| `nearestStores` | integer (1 to 20) | `5` | no |
| `minQuantity` | integer (≥ 1) | — | no |
| `maxDistanceKm` | number (> 0) | — | no |

`storeIds` takes precedence, then `near`, then `countryCode`. If only `countryCode` is given, the tool searches all catalog stores for that country. If none of the three is given, it searches all 129 known stores. `near`, `nearestStores` and `maxDistanceKm` are explained under [Finding stores by place](#finding-stores-by-place). `minQuantity` excludes stores with quantity below the threshold.

**Output** for `{ "itemNo": "20522046", "storeIds": ["399", "039", "216", "149", "026"], "maxResults": 3 }`:
```json
[
  {
    "storeId": "026",
    "storeLabel": "026 (Canton, MI)",
    "availableForCashCarry": true,
    "quantity": 361,
    "messageType": "HIGH_IN_STOCK"
  },
  {
    "storeId": "399",
    "storeLabel": "399 (Burbank, CA)",
    "availableForCashCarry": true,
    "quantity": 75,
    "messageType": "HIGH_IN_STOCK"
  },
  {
    "storeId": "216",
    "storeLabel": "216 (Calgary, AB, CA)",
    "availableForCashCarry": true,
    "quantity": 61,
    "messageType": "HIGH_IN_STOCK"
  }
]
```

With `near`, each row also has `distanceKm`, as in [Finding stores by place](#finding-stores-by-place).

Returns `[]` if no store has the item in stock. "All known stores" means the 129 entries in `src/data/stores.ts`.

**Note on failures:** stores that return a store-level error (405 invalid store ID) are silently excluded from results rather than appearing as rows. Use `compare_store_stock` with the same `storeIds` to inspect per-store `errors` directly.

---

### `check_cart_availability`

Check whether all items in a shopping list are available in sufficient quantity at a single IKEA store.

**Input**
| param | type | default | required |
|---|---|---|---|
| `storeId` | string | — | yes |
| `items` | array of `{ itemNo, quantity }` (1 to 20 items) | — | yes |
| `items[].itemNo` | string | — | yes |
| `items[].quantity` | integer (1 to 99) | `1` | no |

**Output** for `{ "storeId": "256", "items": [{ "itemNo": "20522046", "quantity": 2 }] }`
```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "allSufficient": true,
  "items": [
    {
      "itemNo": "20522046",
      "quantity": 2,
      "inStock": 63,
      "inRange": true,
      "sufficient": true,
      "eligibleForStockNotification": false,
      "errors": []
    }
  ]
}
```

`allSufficient` is `true` only when every item has `sufficient: true`. Items not stocked appear with `inStock: null` and a 404 error. An invalid `storeId` (405) propagates to all items.

---

### `find_best_store_for_cart`

Find the best store to buy multiple items in one trip. Ranks stores by how many cart items are available in sufficient quantity, then by total in-stock sum. Optionally pass `countryCode`, `near` or explicit `storeIds`.

**Input**
| param | type | default | required |
|---|---|---|---|
| `items` | array of `{ itemNo, quantity }` (1 to 20 items) | — | yes |
| `items[].itemNo` | string | — | yes |
| `items[].quantity` | integer (1 to 99) | `1` | no |
| `storeIds` | string[] | — | no |
| `countryCode` | `"US"` \| `"CA"` \| `"NO"` \| `"KR"` \| `"GB"` \| `"IE"` \| `"AU"` | — | no |
| `near` | `{ latitude, longitude }` (numbers) | — | no |
| `nearestStores` | integer (1 to 20) | `5` | no |
| `maxDistanceKm` | number (> 0) | — | no |
| `maxResults` | integer (1 to 50) | `3` | no |

`storeIds` takes precedence, then `near`, then `countryCode`. If only `countryCode` is given, the tool searches all catalog stores for that country. If none of the three is given, it searches all 129 known stores. `near`, `nearestStores` and `maxDistanceKm` are explained under [Finding stores by place](#finding-stores-by-place).

**Output** for workflow 4 below, shortened to the first of three stores:
```json
[
  {
    "storeId": "003",
    "storeLabel": "003 (Richmond, BC, CA)",
    "allSufficient": false,
    "fulfilledCount": 2,
    "totalCount": 3,
    "items": [
      { "itemNo": "20522046", "quantity": 2, "inStock": 224, "sufficient": true },
      { "itemNo": "40477340", "quantity": 1, "inStock": 10, "sufficient": true },
      { "itemNo": "89268919", "quantity": 1, "inStock": null, "sufficient": false }
    ]
  }
]
```

`fulfilledCount` is the number of items with `sufficient: true`. Stores are sorted by `fulfilledCount`, highest first. Ties are broken by distance when `near` is given, then by total stock, highest first, then by `storeId`. With `near`, each row also has `distanceKm`. Stores with invalid IDs (405) are excluded.

---

## Example workflows

### 1. Search → inspect → check one store

```
1. search_products       { "query": "BILLY bookcase" }
   → pick itemNo from results, e.g. "20522046"

2. get_product_details   { "itemNo": "20522046" }
   → confirms name, price, dimensions before checking stock

3. check_store_stock     { "itemNo": "20522046", "storeId": "399" }
   → "quantity": 75, "messageType": "HIGH_IN_STOCK", and salesLocations starts with
     { "type": "AISLE_AND_BIN", "aisle": "38", "bin": "01", ... }
   → the shopper finds the bookcase in aisle 38, bin 01 of the self-serve area
```

### 2. Shopping list at one store

Check whether several items are available in a single trip:

```json
{
  "tool": "check_multi_item_stock",
  "storeId": "399",
  "itemNos": ["20522046", "40477340", "89268919"]
}
```

Returns one entry per item in the same order — items not stocked appear with `availableForCashCarry: false` and a 404 error.

### 3. Best store from a mixed US + Canada subset

```json
{
  "tool": "find_best_store_for_item",
  "itemNo": "20522046",
  "storeIds": ["399", "039", "216", "149", "026"],
  "maxResults": 3
}
```

Returns the top 3 stores by in-stock quantity across the mixed US/Canada subset. Omit `storeIds` to search all 129 known stores.

### 4. Best store for a shopping list

Find which store can fulfill the most items from a multi-item cart:

```json
{
  "tool": "find_best_store_for_cart",
  "items": [
    { "itemNo": "20522046", "quantity": 2 },
    { "itemNo": "40477340", "quantity": 1 },
    { "itemNo": "89268919", "quantity": 1 }
  ],
  "countryCode": "CA",
  "maxResults": 3
}
```

Returns the top 3 Canada stores ranked by how many items they can fully supply. Use `check_cart_availability` to then verify exact quantities at the chosen store.

### 5. Norway: search in Norwegian, then compare every Norwegian store

```
1. search_products       { "query": "billy bokhylle", "countryCode": "NO" }
   → Norwegian names and NOK prices; langCode defaults to "no"

2. compare_store_stock   { "itemNo": "00263850", "countryCode": "NO" }
   → one row per Norwegian store, labelled like "095 (Furuset, Oslo, NO)"
```

### 6. South Korea: the white BILLY near Seoul

```
1. search_products            { "query": "billy", "countryCode": "KR", "size": 1 }
   → "BILLY 빌리" 책장, 화이트, 80x28x202 cm, 89900 KRW, itemNo 00522047; langCode defaults to "ko",
     and { "langCode": "en" } gives "BILLY" Bookcase, white, at the same price

2. find_best_store_for_item   { "itemNo": "00522047", "near": { "latitude": 37.57, "longitude": 126.98 }, "maxResults": 3 }
   → 522 (Goyang, Seoul, KR) 12.3 km, 810 in stock
     726 (Gangdong, Seoul, KR) 15.6 km, 19 in stock
     373 (Gwangmyeong, Seoul, KR) 18.3 km, 1159 in stock

3. check_store_stock          { "itemNo": "00522047", "storeId": "522" }
   → 810, HIGH_IN_STOCK, salesLocations[0]: AISLE_AND_BIN, "Self serve furniture area", aisle "29", bin "00"
```

Results from a real call on 3 December 2026. `compare_store_stock` with `"countryCode": "KR"` gives one row per Korean
store; the small store in Daejeon answers `inRange: false` for the bookcase, because it does not sell it.

### 7. United Kingdom: the white BILLY near central London

```
1. search_products            { "query": "billy", "countryCode": "GB", "size": 1 }
   → "BILLY" Bookcase, 80x28x202 cm, 55 GBP, itemNo 00263850; langCode defaults to "en"

2. find_best_store_for_item   { "itemNo": "00263850", "near": { "latitude": 51.51, "longitude": -0.13 }, "maxResults": 3 }
   → 702 (Oxford Street, London, GB) 1 km, 2 in stock
     642 (Hammersmith, London, GB) 7.1 km, 6 in stock
     141 (Wembley, London, GB) 10.3 km, 149 in stock
```

Results from a real call on 3 December 2026. The two closest stores have few; Wembley, 10 km out, has
149. Ireland and Australia work the same way with `"countryCode": "IE"` or `"AU"`.

---

## Build and test

```bash
npm install
npm run build        # tsc → dist/
npm run typecheck    # type-check without emit
npm test             # unit tests
node smoke.mjs       # end-to-end stdio smoke test
```

`smoke.mjs` (`npm run smoke`) drives the built server over stdio against the live IKEA API, including the same five steps for each country outside North America from one table of countries, and prints pass/fail lines to stdout; `smoke-http.mjs` does the same over HTTP.

## Transports

**stdio** (default — for Claude Desktop / MCP CLI):
```bash
npx ikea-mcp          # after npm install (uses bin entry)
node dist/index.js    # after local build
npm run dev           # dev (tsx, no build needed)
```

**Streamable HTTP** (for remote / network clients):
```bash
node dist/http.js          # listens on http://localhost:3000/mcp
PORT=8080 node dist/http.js
# or during dev:
npm run dev:http
```

Requests must include `Accept: application/json, text/event-stream`. Stateless — no session management.

## Deploy (HTTP transport)

Tested target: **Railway** (also works on Render, Heroku, or any Procfile-aware host).

```bash
# 1. build
npm install && npm run build

# 2. run (Procfile: web: node dist/http.js)
#    PORT is set automatically by the host
node dist/http.js
```

The `Procfile` in the repo root declares `web: node dist/http.js`. `PORT` is read from the environment (default `3000`). No other env vars required.

Endpoints after deploy:
- `POST /mcp` — MCP Streamable HTTP (requires `Accept: application/json, text/event-stream`)
- `GET /health` — returns `{"status":"ok"}`

> **Security note:** Set `API_KEY` to protect the `/mcp` endpoint. Requests without a matching `x-api-key` header return 401. `/health` is always open. The server is read-only — no cart, order, or account operations are possible.
>
> ```bash
> API_KEY=your-secret node dist/http.js
> ```

## Connecting a remote MCP client (HTTP)

Point your MCP client at `https://<your-host>/mcp`.

**Claude Desktop** (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "ikea-mcp": {
      "type": "http",
      "url": "https://<your-host>/mcp"
    }
  }
}
```

**`.mcp.json`** (project-local, Claude Code):
```json
{
  "mcpServers": {
    "ikea-mcp": {
      "type": "http",
      "url": "https://<your-host>/mcp"
    }
  }
}
```

**Manual / curl** (for debugging):
```bash
curl -X POST https://<your-host>/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

The `Accept: application/json, text/event-stream` header is required by the MCP SDK — requests without it will be rejected with a `-32000` error.

## Store IDs

Store metadata (ID → city label) lives in `src/data/stores.ts`. 61 US stores confirmed from `ikea.com/us/en/stores/` pages and IKEA's public store list; 16 Canada stores confirmed from `ikea.com/ca/en/stores/` pages (all probed against the stock API). 8 Norway stores, 7 of them confirmed from `ikea.com/no/no/stores/` pages (store code in the page's embedded business-unit JSON), all probed against the stock API, and the small store `1352` (Østfoldhallene, Østfold, NO) from IKEA's Norwegian store list, probed with `node scripts/audit-catalog.mjs --probe`. 6 South Korea, 26 United Kingdom, 2 Ireland and 10 Australia stores from IKEA's store lists for those countries, each probed with `node scripts/audit-catalog.mjs --probe`.

Confirmed compatible `storeId` formats:
- Standard 3-digit: `"399"` (Burbank, CA, US), `"921"` (Brooklyn, NY, US), `"216"` (Calgary, AB, CA)
- Leading-zero 3-digit: `"026"` (Canton, MI, US), `"039"` (Montreal, QC, CA)
- 4-digit: `"1129"` (Syracuse, NY, US)

Norwegian IDs use the same 3-digit formats, e.g. `"095"` (Furuset, Oslo, NO) and the leading-zero `"007"` (Sørlandet, Kristiansand, NO).

Outside the US and Canada, a label follows IKEA's own store name: "IKEA Seoul - Goyang" is `"522"` (Goyang, Seoul, KR), the small store "IKEA Daejeon - Hyundai Premium" is `"1358"` (Hyundai Premium, Daejeon, KR), and "IKEA Belfast", a name with no " - ", is `"113"` (Belfast, GB).

An invalid or unsupported `storeId` returns a 405 error in the `errors` array.

## Item numbers

`itemNo` fields accept several formats — all are normalised to 8 digits internally:

| Input | Normalised |
|---|---|
| `"20522046"` | `"20522046"` |
| `"522132"` | `"00522132"` |
| `"005.221.32"` | `"00522132"` |
| `"5-221-32"` | `"00522132"` |

6- and 7-digit inputs are left-padded to 8 digits. 8- and 9-digit inputs are kept as-is. Values outside 6–9 digits after stripping are rejected.

Item numbers are per market. An item found with `countryCode: "US"` may not exist in the Norwegian range; stock tools then return `inRange: false` (in South Korea and Australia, a 404 "item not stocked at this store" error). Search with the country you intend to shop in.

## Supported countries

| Country | Code | Store count |
|---|---|---|
| United States | `US` | 61 |
| Canada | `CA` | 16 |
| Norway | `NO` | 8 |
| South Korea | `KR` | 6 |
| United Kingdom | `GB` | 26 |
| Ireland | `IE` | 2 |
| Australia | `AU` | 10 |

Searches default to the country's language: Norwegian (`no`) in Norway, Korean (`ko`) in South Korea and English
(`en`) in the others. Pass `"langCode": "en"` in Norway or South Korea for English product names; the prices and
item numbers stay the same.

Use `list_stores` to get the current catalog. Every store in it answered the stock API when it was added, and a weekly job checks the catalog against IKEA's store lists. To add a store or a country, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Rate limits & reliability

- Fan-out requests (country-wide `compare_store_stock` / `find_best_store_for_item`) are capped at **10 concurrent** outbound requests.
- `fetchJson` retries **once** after 500 ms on 5xx, 429, or network errors. 404 and 405 are not retried (they are semantic responses, not transient failures).
- `Retry-After` header is respected for 429 responses.
- Do not use in high-frequency loops — the upstream IKEA API has no published rate limit but will block repeated bursts.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `405` in `errors` | Invalid `storeId` — use `list_stores` to find valid IDs |
| `404` in `errors` | Item not stocked at that store |
| `inRange: false`, empty `errors` | Item not sold at that store or in that market — search with the matching `countryCode` |
| Empty `find_best_store_for_item` result | No searched store has the item in stock, `minQuantity` is too high, or no store is within `maxDistanceKm` |
| `restocks: []` | IKEA sent no planned delivery of the item to that store. It usually sends none for an item in stock |
| `salesLocations: []` | IKEA named no place in the store, or the row is an error row or an `inRange: false` row |
| Slow `countryCode` query | Normal — fan-out to all country stores (capped at 10 concurrent) |
| `itemNo` validation error | Input must resolve to 6–9 digits; see Item numbers above |
