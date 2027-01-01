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

<img src="docs/demo.svg" alt="A Claude Code session. The prompt asks which IKEA stores near Seoul, London and Sydney have the white BILLY bookcase in stock. Claude calls search_products for South Korea, the United Kingdom and Australia, the first in Korean, then find_best_store_for_item near each city with that country's item number. It answers with the stores near each city and how many each has, with the price in won, pounds and Australian dollars." width="860">

A replay of a real Claude Code session with ikea-mcp 2.0.0 on 3 December 2026. The answer is unedited, each tool
result is cut to one line, as is a long call, and the real run took 11.1 seconds.

## What you can do

Ask your assistant in plain language. ikea-mcp gives it these abilities:

- Search IKEA products by keyword, with price, rating, color and size, in each country's language and currency
  (`search_products`), and only those that a store has in stock or that fit a budget (`storeId`, `minPrice`, `maxPrice`).
  A price that only IKEA Family members pay says so, and gives the regular price too.
- Check the live stock of an item at one store (`check_store_stock`), or of several items at once
  (`check_multi_item_stock`).
- Find the nearest stores that have an item (`find_best_store_for_item` with `near`, and `maxDistanceKm` to set a
  radius).
- Find the store that can fill a whole shopping list, or most of it (`find_best_store_for_cart`).
- Compare the stock of an item across every store in a country (`compare_store_stock` with `countryCode`).
- Tell where in the store to pick an item up, by aisle and bin or by department, and when IKEA expects more
  (`salesLocations` and `restocks` in the stock results). For a set, such as a bed with its slats, that is the place of
  each part (`parts`).
- Say when IKEA expects more at a store that is out of an item (`restocks` in the answers of the ranking and shopping list
  tools), and whether IKEA delivers it to homes in the country (`check_delivery`).
- Say when a store is open, with its holidays and special hours, and where it is (`get_store_hours`).
- Run the server locally over stdio, or host it over Streamable HTTP for remote clients (see [Transports](#transports)).

## Get started

**Claude Desktop, without Node.js or a config file:** download `ikea-mcp.mcpb` from the
[latest release](https://github.com/taejin5314/ikea-mcp/releases/latest) and open it, or drag it into the Claude Desktop
window. It does not update itself: to update, install the file of a newer release.

**Any MCP client:** you add ikea-mcp to your client and ask it a stock question. The first start downloads the package with `npx`, so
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

3. Ask your assistant a question, such as:

   > Which IKEA store near Toronto has the white BILLY bookcase in stock, and where in the store do I find it?

   Your client may ask you to allow each ikea-mcp tool the first time. The assistant then calls the tools and answers
   with the stores near Toronto that have the bookcase, how many each one has, and the aisle and bin where it is.

## Example

This is the session in the demo, captured on 3 December 2026 with Claude Code 2.1.335, `claude-sonnet-5-5` and
ikea-mcp 2.0.0 (`npx -y ikea-mcp@2.0.0`). The session was asked for a short answer. It ran with
`--append-system-prompt "Answer in English, in at most six short lines."`. Stock numbers change, so the same prompt
today gives different counts.

The prompt:

> Which IKEA stores near Seoul, London and Sydney have the white BILLY bookcase in stock?

The assistant made six ikea-mcp calls, in this order:

1. `search_products` `{"query":"BILLY 책장 화이트","countryCode":"KR"}`
2. `search_products` `{"query":"BILLY bookcase white","countryCode":"GB"}`
3. `search_products` `{"query":"BILLY bookcase white","countryCode":"AU"}`
4. `find_best_store_for_item` `{"itemNo":"00522047","countryCode":"KR","near":{"latitude":37.5665,"longitude":126.978},"maxResults":5,"maxDistanceKm":80}`
5. `find_best_store_for_item` `{"itemNo":"00263850","countryCode":"GB","near":{"latitude":51.5074,"longitude":-0.1278},"maxResults":5,"maxDistanceKm":80}`
6. `find_best_store_for_item` `{"itemNo":"10616564","countryCode":"AU","near":{"latitude":-33.8688,"longitude":151.2093},"maxResults":5,"maxDistanceKm":80}`

The answer, unedited:

> White BILLY, 80×28×202 cm (other sizes not checked); stock counts per store, nearest to each city centre first:
>
> **Seoul** (#00522047, ₩89,900): Goyang 810 · Gangdong 19 · Gwangmyeong 1,159 · Giheung 169
>
> **London** (#00263850, £55; 5 closest stores): Oxford Street 2 · Hammersmith 6 · Greenwich 34 · Wembley 146 · Croydon 171
>
> **Sydney** (#10616564, A$129): Tempe 41 · Rhodes 78 · Marsden Park 51
>
> All listed stores show cash-and-carry availability. Stock can change, so recheck before travelling, especially for Oxford Street.
>
> Want a different size, such as 40×28×202 or 80×28×106 cm?

The full tool results are in [`docs/demo/session.json`](docs/demo/session.json). The bookcase has a different item
number in each of the three countries, and each number came from that country's search: `00522047` in South Korea,
`00263850` in the United Kingdom and `10616564` in Australia.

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

These are real responses from the live IKEA API. The search sample comes from the 2.3.0 code, captured on 30 December
2026. The other samples come from ikea-mcp 2.0.0 on npm, captured on 3 December 2026.

`search_products` `{ "query": "BILLY bookcase", "countryCode": "CA", "size": 3 }`. `designText` and `measureText` tell
the two white BILLY sizes apart. `variants` lists the other colors of the first one, each with its own `itemNo`, and
`numberOfVariants` is IKEA's count of them.

```json
{
  "total": 120,
  "unreadable": 0,
  "items": [
    {
      "itemNo": "20522046",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 90, "currencyCode": "CAD" },
      "pipUrl": "https://www.ikea.com/ca/en/p/billy-bookcase-white-20522046/",
      "designText": "white",
      "measureText": "80x28x202 cm (31 1/2x11x79 1/2 \")",
      "variants": [
        { "itemNo": "50508652", "designText": "brown walnut effect", "measureText": "80x28x202 cm (31 1/2x11x79 1/2 \")", "salesPrice": { "amount": 100, "currencyCode": "CAD" } },
        { "itemNo": "40477340", "designText": "black oak effect", "measureText": "80x28x202 cm (31 1/2x11x79 1/2 \")", "salesPrice": { "amount": 100, "currencyCode": "CAD" } },
        { "itemNo": "10508932", "designText": "oak effect", "measureText": "80x28x202 cm (31 1/2x11x79 1/2 \")", "salesPrice": { "amount": 100, "currencyCode": "CAD" } }
      ],
      "numberOfVariants": 3,
      "ratingValue": 4.5,
      "ratingCount": 2186
    },
    {
      "itemNo": "50522040",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 70, "currencyCode": "CAD" },
      "pipUrl": "https://www.ikea.com/ca/en/p/billy-bookcase-white-50522040/",
      "designText": "white",
      "measureText": "40x28x202 cm (15 3/4x11x79 1/2 \")",
      "numberOfVariants": 4,
      "ratingValue": 4.7,
      "ratingCount": 1743
    }
  ]
}
```

`find_best_store_for_item` `{ "itemNo": "20522046", "countryCode": "CA", "maxResults": 3 }`

```json
{
  "stores": [
    { "storeId": "003", "storeLabel": "003 (Richmond, BC, CA)", "quantity": 224, "messageType": "HIGH_IN_STOCK" },
    { "storeId": "256", "storeLabel": "256 (Etobicoke, ON, CA)", "quantity": 61, "messageType": "HIGH_IN_STOCK" },
    { "storeId": "040", "storeLabel": "040 (Burlington, ON, CA)", "quantity": 60, "messageType": "HIGH_IN_STOCK" }
  ],
  "searched": 16,
  "leftOut": [
    { "storeId": "349", "storeLabel": "349 (Edmonton, AB, CA)", "reason": "no_quantity" },
    { "storeId": "659", "storeLabel": "659 (Toronto Downtown, ON, CA)", "reason": "not_sold_here" }
  ]
}
```

The tool asked all 16 stores in Canada. It ranked 3 and left out 2, each with its reason. The other 11 have the
bookcase but did not make the top 3.

`find_best_store_for_cart` with the two BILLY sizes, ranked by how much of the cart each store can fill:
`{ "items": [{ "itemNo": "20522046", "quantity": 2 }, { "itemNo": "50522040", "quantity": 1 }], "countryCode": "CA", "maxResults": 2 }`

```json
{
  "stores": [
    {
      "storeId": "040",
      "storeLabel": "040 (Burlington, ON, CA)",
      "allSufficient": true,
      "fulfilledCount": 2,
      "totalCount": 2,
      "items": [
        { "itemNo": "20522046", "quantity": 2, "inStock": 60, "sufficient": true },
        { "itemNo": "50522040", "quantity": 1, "inStock": 64, "sufficient": true }
      ]
    }
  ],
  "searched": 16,
  "leftOut": []
}
```

`check_store_stock` `{ "itemNo": "20522046", "storeId": "256" }`. `salesLocations` names the shelf in the Etobicoke
store.

```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "availableForCashCarry": true,
  "inRange": true,
  "quantity": 61,
  "messageType": "HIGH_IN_STOCK",
  "eligibleForStockNotification": false,
  "restocks": [],
  "salesLocations": [
    { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "00" }
  ],
  "errors": []
}
```

The search sample shows two of three items, leaves out `imageUrl`, and leaves out the second item's `variants`. The
`find_best_store_for_item` sample leaves
out `availableForCashCarry`. The cart sample shows one of two stores. The `check_store_stock` sample is complete.

## Tools

| Tool                       | What it does                                                           |
| -------------------------- | ---------------------------------------------------------------------- |
| `search_products`          | Search IKEA products by keyword                                        |
| `get_product_details`      | Get details for a single product by item number                        |
| `list_stores`              | List known store IDs and labels, optionally filtered by country        |
| `find_nearby_stores`       | Find the stores closest to a place, with the distance in km            |
| `get_store_hours`          | Get the opening hours of stores for the coming days, and their addresses |
| `check_store_stock`        | Check cash-and-carry stock at one store                                |
| `check_multi_item_stock`   | Check stock for multiple items at one store                            |
| `compare_store_stock`      | Compare stock across explicit stores or a whole country                |
| `find_best_store_for_item` | Rank the stores in one place by stock, and say why others were left out |
| `check_cart_availability`  | Check whether every item in a shopping list is available at one store  |
| `find_best_store_for_cart` | Rank the stores in one place by how much of a cart they can fill       |
| `check_delivery`           | Check whether IKEA delivers items to homes in a country                |

## Finding stores by place

Nobody knows IKEA store IDs, so the ranking tools take a place. Pass `near` with the latitude and longitude of the
user's city (an assistant can supply an approximate city-centre coordinate) and they search only the closest stores
and answer nearest first:

`find_best_store_for_item` `{ "itemNo": "20522046", "near": { "latitude": 43.65, "longitude": -79.38 } }`

```json
{
  "stores": [
    { "storeId": "256", "storeLabel": "256 (Etobicoke, ON, CA)", "quantity": 61, "messageType": "HIGH_IN_STOCK", "distanceKm": 12.9 },
    { "storeId": "149", "storeLabel": "149 (North York, ON, CA)", "quantity": 25, "messageType": "HIGH_IN_STOCK", "distanceKm": 13.1 },
    { "storeId": "372", "storeLabel": "372 (Vaughan, ON, CA)", "quantity": 31, "messageType": "HIGH_IN_STOCK", "distanceKm": 19.5 }
  ],
  "searched": 5,
  "leftOut": [
    { "storeId": "659", "storeLabel": "659 (Toronto Downtown, ON, CA)", "reason": "not_sold_here", "distanceKm": 1.1 }
  ]
}
```

Captured with ikea-mcp 2.0.0 from npm on 3 December 2026. The sample leaves out
`availableForCashCarry`. The closest store, Toronto Downtown, does not sell this bookcase, so it is in `leftOut`
instead of missing without a word.

- `near` searches the 5 closest stores by default; set `nearestStores` (1–20) to widen it. Add `countryCode` to stay
  inside one country near a border.
- `maxDistanceKm` (a number greater than 0), used together with `near`, leaves out stores farther than that
  straight-line distance, as in `{ "itemNo": "20522046", "near": { "latitude": 43.65, "longitude": -79.38 }, "maxDistanceKm": 100 }`.
  If no store is within it the tools return `{ "stores": [], "searched": 0, "leftOut": [] }` and send no request to
  IKEA. It is ignored when explicit `storeIds` are given; without `near` and without `storeIds` the call is rejected
  with `maxDistanceKm needs near`.
- Which stores are searched: explicit `storeIds`, else the stores closest to `near`, else every store in
  `countryCode`. A call with none of the three is rejected, because item numbers differ by country. The tools never
  search every store.
- `find_nearby_stores` returns just the stores and distances, without a stock lookup.
- Distances are straight-line. Coordinates come from IKEA's public store lists and are generated by
  `scripts/update-store-coordinates.mjs`; a store without a known coordinate is left out of distance searches.

## How it is built

- **Two transports from one server.** stdio for local clients and stateless Streamable HTTP for remote ones, with
  an optional key on `/mcp`, a check that keeps other sites' web pages out, and an open `/health` endpoint.
- **One request for a country.** A country-wide query asks IKEA once for all its stores. Only a store that this answer
  leaves out is asked itself, as is every store of a search by `near` or `storeIds`: in parallel, capped at 10 concurrent
  requests, with one retry on 5xx, 429 or network errors. A store that IKEA does not answer for is named in the answer,
  and the other stores are answered as usual.
- **Errors that mean something.** A 404 is "not stocked here", a 405 is "not a valid store" and `inRange: false`
  is "not sold in this market"; each comes back as data on the row instead of failing the whole call, so an
  assistant can explain a partial answer.
- **Failures the assistant can read.** Invalid arguments and upstream failures come back as tool results marked
  `isError`, naming the field to fix, instead of protocol errors a client may hide. A request to IKEA times out after
  10 seconds, and a whole tool call after 30.
- **A changed IKEA response is noticed.** IKEA's search results, stock and store lists are checked against zod schemas where they
  enter the server. When IKEA renames or moves a field that the server requires, such as a product's name or price, the
  call fails with an error that names the field. When only some products on a page do not fit, `search_products` answers
  the others and counts these in `unreadable`. Some fields may be missing, such as the photo or the rating: the answer
  then has `null` or `[]` there, and no error. The daily smoke test fails when the photo, the rating, the color, the
  size, the quantity or the shelf is missing from every product or store it asks about.
- **Declared read-only.** Every tool carries MCP annotations (`readOnlyHint`, a title), so clients know they
  change nothing.
- **Watched daily.** A scheduled job runs the smoke test against the live API and opens an issue when IKEA changes
  something. A weekly job compares the store catalog with IKEA's own store lists and opens an issue when a store
  opens or closes.
- **Forgiving input.** Item numbers are accepted as `20522046`, `005.221.32` or `5-221-32` and normalised.
- **Small surface.** Three runtime dependencies (the MCP SDK's server and Node packages, and zod), inputs validated with zod schemas, unit tests
  on the logic and smoke tests over both transports against the live API.

## Limitations

- Uses unofficial public IKEA APIs: no SLA, and it may break without notice.
- Only the countries under [Supported countries](#supported-countries), with 480 stores in all: every store and
  small-format store IKEA lists as selling cash-and-carry in those countries and that has stock. Ukraine is not one of
  them: IKEA's search there has almost no products.
  Plan-and-order points are excluded because they carry no stock.
- The ranking tools search one place per call: `near`, `countryCode` or `storeIds`. Item numbers differ by country,
  so there is no search of every store.
- Stock is cash-and-carry only. Home delivery and click-and-collect are a yes or no for a whole country: whether IKEA
  delivers to an address, when and for how much is only on the product's page.
- Read-only: no cart, order or account operations.
- `search_products` returns at most `size` items, and `size` is at most 50. The tool drops the entries in IKEA's
  results that are not products, so it can return fewer. On 3 December 2026, `size: 50` returned 48 items for each of
  three queries. `total` is IKEA's count of all matching products.
- The HTTP transport is open by default. Set the `API_KEY` environment variable to require a key on `/mcp`.

## Tool reference

Every tool answers JSON. The text of an answer has no line breaks; they are here to make the examples easy to read. A
client that takes `structuredContent` gets the same answer there, and each tool lists its shape as `outputSchema`.
The answers of `compare_store_stock` and `check_multi_item_stock` are lists. MCP versions before `2026-07-28` allow only
an object in `structuredContent`, so a client of such a version finds the list there as `{ "result": [...] }`.

### `search_products`

Search IKEA products by keyword. Each item has its color in `designText` and its size in `measureText`, so a model
can tell sizes apart. IKEA shows one item for each product and puts the product's other colors in `variants`, and sometimes
another version of it, such as a dresser with a glass top. If the one you want is not an item, look there for its `itemNo`. `measureText` is an empty string when IKEA sends no size for the product. On 3 December 2026
that was 46 of the 48 results for `chair`. Either field is `null` when IKEA leaves it out.

**Input**
| param | type | default | required |
|---|---|---|---|
| `query` | string (at least 1 character) | — | yes |
| `countryCode` | string (2 letters): a code under [Supported countries](#supported-countries) | `"US"` | no |
| `langCode` | string (2 letters) | the country's language under [Supported countries](#supported-countries) | no |
| `size` | integer (1 to 50) | `10` | no |
| `storeId` | string: a store of `countryCode`, from `list_stores` or `find_nearby_stores` | — | no |
| `minPrice`, `maxPrice` | number, in the currency of the country | — | no |
| `sortBy` | `"lowestPrice"`, `"highestPrice"`, `"newest"` or `"popular"` | the best matches first | no |

With `storeId`, the answer has only products that the store has in stock. That holds for the items, not for the other
colors in their `variants`. A price range is for `amount`, which can be a price for members. For example,
`{ "query": "desk", "storeId": "399", "minPrice": 50, "maxPrice": 150, "sortBy": "lowestPrice" }` finds the desks between
$50 and $150 that are in Burbank now. Without `minPrice`, `lowestPrice` starts with the parts of a desk, such as its legs.

**Output** for `{ "query": "BILLY bookcase", "size": 1 }`
```json
{
  "total": 286,
  "unreadable": 0,
  "items": [
    {
      "itemNo": "20522046",
      "name": "BILLY",
      "typeName": "Bookcase",
      "salesPrice": { "amount": 65, "currencyCode": "USD", "membersOnly": true, "regularAmount": 79, "validTo": "2027-01-10" },
      "pipUrl": "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
      "designText": "white",
      "measureText": "31 1/2x11x79 1/2 \"",
      "variants": [
        { "itemNo": "50508652", "designText": "brown walnut effect", "measureText": "31 1/2x11x79 1/2 \"", "salesPrice": { "amount": 89, "currencyCode": "USD" } },
        { "itemNo": "40477340", "designText": "black oak effect", "measureText": "31 1/2x11x79 1/2 \"", "salesPrice": { "amount": 89, "currencyCode": "USD" } }
      ],
      "numberOfVariants": 4,
      "ratingValue": 4.5,
      "ratingCount": 2186,
      "imageUrl": "https://www.ikea.com/us/en/images/products/billy-bookcase-white__1590272_pe1038911_s5.jpg"
    }
  ]
}
```

`salesPrice` is the price on IKEA's product page, and says when not everyone pays it:

| key | when |
|---|---|
| `amount`, `currencyCode` | always |
| `membersOnly: true` | only IKEA Family members pay `amount`. Everyone else pays `regularAmount` |
| `regularAmount` | for an offer, to members or to everyone: the price without the offer |
| `validTo` | for an offer: its last day |
| `lowerInStore: true` | `amount` is the online price, and IKEA's stores ask less. IKEA does not say how much |

The example was captured on 1 January 2027. On that day 117 of 475 products in ten searches in South Korea had a price for
members only.

`variants` has one entry for each other color that IKEA lists, in IKEA's order, and is `[]` when IKEA lists none. The
example shows two of the four. IKEA lists at most six. `numberOfVariants` is IKEA's count of all of them, or `null` when
IKEA sends no count. When it is higher than the length of `variants`, the list and its prices are not complete. On 22
December 2026 a VIMLE sofa in Germany had 17 and listed six. To look for one that is not listed, add its color to the
query. That does not always find it: on the same day it found 33 of 51 items that were not listed, in searches in five
countries. `ratingValue` and `ratingCount` are `null` when IKEA sends no rating for the product, and `imageUrl` is
`null` when IKEA has no photo of it yet. `unreadable` is the number of products on the page that the server left out
because IKEA sent them without a field it needs, such as the price.

---

### `get_product_details`

Get details for a single IKEA product by item number. The answer has the same keys as an item of `search_products`,
`variants` included. Item numbers differ by country: when the country's catalog has no such item, the error says so.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `countryCode` | string (2 letters): a code under [Supported countries](#supported-countries) | `"US"` | no |
| `langCode` | string (2 letters) | the country's language under [Supported countries](#supported-countries) | no |

**Output** for `{ "itemNo": "20522046" }`
```json
{
  "itemNo": "20522046",
  "name": "BILLY",
  "typeName": "Bookcase",
  "salesPrice": { "amount": 65, "currencyCode": "USD", "membersOnly": true, "regularAmount": 79, "validTo": "2027-01-10" },
  "pipUrl": "https://www.ikea.com/us/en/p/billy-bookcase-white-20522046/",
  "designText": "white",
  "measureText": "31 1/2x11x79 1/2 \"",
  "variants": [
    { "itemNo": "50508652", "designText": "brown walnut effect", "measureText": "31 1/2x11x79 1/2 \"", "salesPrice": { "amount": 89, "currencyCode": "USD" } },
    { "itemNo": "40477340", "designText": "black oak effect", "measureText": "31 1/2x11x79 1/2 \"", "salesPrice": { "amount": 89, "currencyCode": "USD" } }
  ],
  "numberOfVariants": 4,
  "ratingValue": 4.5,
  "ratingCount": 2186,
  "imageUrl": "https://www.ikea.com/us/en/images/products/billy-bookcase-white__1590272_pe1038911_s5.jpg"
}
```

The example shows two of the four `variants`.

> `shortDescription` and `materials` are not available from the underlying API.

---

### `list_stores`

List the stores in the catalog, with their IDs and labels.

**Input**
| param | type | default | required |
|---|---|---|---|
| `countryCode` | a code under [Supported countries](#supported-countries) | — | no |

Without `countryCode`, the tool lists all 480 stores.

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
| `countryCode` | a code under [Supported countries](#supported-countries) | — | no |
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

### `get_store_hours`

Get when stores are open, day by day from today, and their addresses. The stock tools also answer for a store that is
closed today: on 1 January 2027, 264 of the 480 stores were. The tool sends IKEA one request per country of the stores.

**Input**
| param | type | default | required |
|---|---|---|---|
| `storeIds` | string[] (1 to 10), from `list_stores` or `find_nearby_stores` | — | yes |
| `days` | integer (1 to 31) | `7` | no |

**Output** for `{ "storeIds": ["421"], "days": 3 }` on 1 January 2027
```json
{
  "stores": [
    {
      "storeId": "421",
      "storeLabel": "421 (Tempelhof, Berlin, DE)",
      "address": "Sachsendamm 47, Berlin,Tempelhof",
      "timeZone": "Europe/Berlin",
      "localTime": "2027-01-01 19:34",
      "days": [
        { "date": "2027-01-01", "day": "FRI", "open": null, "close": null, "reason": "Neujahr" },
        { "date": "2027-01-02", "day": "SAT", "open": "10:00", "close": "20:00" },
        { "date": "2027-01-03", "day": "SUN", "open": null, "close": null }
      ]
    }
  ]
}
```

`days` starts with today at the store, and `localTime` is the time there now. `open` and `close` are `null` when the store is closed all day; a `close` of `00:00` is midnight at the end of the day. `reason` is there when IKEA gives one for a holiday or for special hours, in the language of the country. The hours are those of the store: its restaurant and its collection point can have others. `days` is `[]` when IKEA gives no hours for the store, and `address`, `timeZone` and `localTime` are `null` when its store list does not have the store.

---

### `check_store_stock`

Check stock at a single IKEA store.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeId` | string (2 to 5 digits) | — | yes |

**Output** for `{ "itemNo": "20522046", "storeId": "256" }`
```json
{
  "storeId": "256",
  "storeLabel": "256 (Etobicoke, ON, CA)",
  "availableForCashCarry": true,
  "inRange": true,
  "quantity": 61,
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

`inRange: false` with an empty `errors` array means the item is not sold at that store or in that country's market (for example a US item number checked against a Norwegian store). Some markets answer such an item with a 404 error, `"meaning": "item not stocked at this store"`, instead; [Item numbers](#item-numbers) says which. Search with the matching `countryCode` to get a local item number.

`restocks` lists the deliveries IKEA plans for the item at this store. Each entry has `earliestDate`, `latestDate`, `quantity` and `reliability`, as IKEA sends them. IKEA usually sends none for an item in stock. A date can be in the past and a quantity can be 0, so treat the list as IKEA's plan, not a promise.

`salesLocations` says where in the store to pick the item up, in IKEA's order. With `type: "AISLE_AND_BIN"`, `aisle` and `bin` name the shelf in the self-serve area. With `type: "DEPARTMENT"`, the item is in a department of the market hall or the showroom, and `aisle` and `bin` are `null`. With `type: "CONTACT_STAFF"`, IKEA names no place and the shopper asks the staff, so `area`, `aisle` and `bin` are `null`. `area` is the department name, or the division name when there is no department. `division` is IKEA's code for the part of the store: `SELF_SERVE`, `MARKET_HALL`, `SHOWROOM`, `WAREHOUSE` or `OTHER` were seen in December 2026.

Both keys are `[]` when IKEA sends nothing, on error rows, and on `inRange: false` rows.

`parts` is there only for a set: a product in several packages with their own item numbers, such as a wardrobe with its doors. About half of IKEA's furniture is sets. A set has no place of its own, so its `salesLocations` is `[]` and `parts` has the place of each part to pick up. IKEA does not say how many of each part the set needs. Part of the answer for `{ "itemNo": "09574367", "storeId": "399" }`, a MALM bed frame with slats, on 1 January 2027:

```json
{
  "salesLocations": [],
  "parts": [
    {
      "itemNo": "00599452",
      "salesLocations": [
        { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "38", "bin": "32" }
      ]
    },
    {
      "itemNo": "90124534",
      "salesLocations": [
        { "type": "AISLE_AND_BIN", "division": "SELF_SERVE", "area": "Self serve furniture area", "aisle": "42", "bin": "13" }
      ]
    }
  ]
}
```

IKEA gave two more places for the second part, left out here.

---

### `compare_store_stock`

Compare stock for one item across multiple stores. Provide explicit `storeIds`, or use `countryCode` to expand to all catalog stores for that country. At least one of `storeIds` or `countryCode` is required.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeIds` | string[] (2 to 10) | — | one of `storeIds`/`countryCode` |
| `countryCode` | a code under [Supported countries](#supported-countries) | — | one of `storeIds`/`countryCode` |
| `sortBy` | `"quantity"` \| `"storeId"` | — | no |

`storeIds` takes precedence. If both are given, `countryCode` has no effect, because each stock lookup goes to one
store by its ID and the store ID decides the market.
`sortBy: "quantity"` sorts descending, null quantities last, `storeId` as tie-breaker. `sortBy: "storeId"` sorts ascending. Without `sortBy`, `storeIds` keep their order, and the stores of a country come in the order of `list_stores`.

**Examples**
```json
{ "itemNo": "20522046", "storeIds": ["399", "026", "921"] }
```
```json
{ "itemNo": "20522046", "countryCode": "CA" }
```

**Output** is an array with one row per store. Each row has the keys of the [`check_store_stock`](#check_store_stock)
output.

**Detecting partial failures:** rows with `errors` containing any code other than `404` indicate a store-level or API failure (e.g. `405` = a store ID that IKEA does not know). Rows with only `404` errors mean the item is simply not stocked at that store — this is expected, not a failure.

Code `0` is this server's own. It means that IKEA gave no usable answer for the store, so its stock is not known. `message` says what came back, such as `HTTP 503`, `no response` or `unreadable answer`. The call fails only when that goes for every store, or for the first ten that the tool asks one by one.

---

### `check_multi_item_stock`

Check cash-and-carry stock for multiple items at a single store in one call.

**Input**
| param | type | default | required |
|---|---|---|---|
| `storeId` | string (2 to 5 digits) | — | yes |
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

Items not stocked at that store appear with `availableForCashCarry: false`, `quantity: null`, and a 404 error entry. A `storeId` that IKEA does not know gives a 405 error on every entry. `restocks`, `salesLocations` and `parts` mean the same as in [`check_store_stock`](#check_store_stock), for each item.

---

### `find_best_store_for_item`

Find the stores that have an item in stock. The tool ranks the stores with a cash-and-carry quantity. Ranked stores are sorted by quantity, highest first, with ties broken by `storeId`. With `near`, the closest store comes first.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNo` | string | — | yes |
| `storeIds` | string[] (1 to 100) | — | one of `storeIds`, `near`, `countryCode` |
| `maxResults` | integer (1 to 50) | `3` | no |
| `countryCode` | a code under [Supported countries](#supported-countries) | — | one of `storeIds`, `near`, `countryCode` |
| `near` | `{ latitude, longitude }` (numbers) | — | one of `storeIds`, `near`, `countryCode` |
| `nearestStores` | integer (1 to 20) | `5` | no |
| `minQuantity` | integer (≥ 1) | — | no |
| `maxDistanceKm` | number (> 0) | — | no |

Every call needs a place: `storeIds`, `near` or `countryCode`. `storeIds` takes precedence, then `near`, then `countryCode`. With only `countryCode`, the tool searches every store in that country. A call with none of the three is an error that tells the caller to pass one, because item numbers differ by country. `near`, `nearestStores` and `maxDistanceKm` are explained under [Finding stores by place](#finding-stores-by-place). `minQuantity` leaves out stores with less than that quantity.

**Output** for `{ "itemNo": "20522046", "storeIds": ["399", "039", "216", "149", "026", "659"], "maxResults": 3 }`, captured from the 2.0.0 code on 3 December 2026:
```json
{
  "stores": [
    {
      "storeId": "026",
      "storeLabel": "026 (Canton, MI)",
      "availableForCashCarry": true,
      "quantity": 358,
      "messageType": "HIGH_IN_STOCK"
    },
    {
      "storeId": "399",
      "storeLabel": "399 (Burbank, CA)",
      "availableForCashCarry": true,
      "quantity": 74,
      "messageType": "HIGH_IN_STOCK"
    },
    {
      "storeId": "216",
      "storeLabel": "216 (Calgary, AB, CA)",
      "availableForCashCarry": true,
      "quantity": 58,
      "messageType": "HIGH_IN_STOCK"
    }
  ],
  "searched": 6,
  "leftOut": [
    {
      "storeId": "659",
      "storeLabel": "659 (Toronto Downtown, ON, CA)",
      "reason": "not_sold_here"
    }
  ]
}
```

- `stores` holds the ranked stores, at most `maxResults`. With `near`, each row also has `distanceKm`, as in [Finding stores by place](#finding-stores-by-place).
- `searched` is how many stores the tool asked.
- `leftOut` lists every store it asked and did not rank, in the order it asked them, with the reason. With `near`, each entry also has `distanceKm`.
- The stores that have the item but did not make the cut are in neither list. There are `searched - stores.length - leftOut.length` of them: 2 in the sample above.

| `reason` | Meaning |
|---|---|
| `unknown_store` | IKEA does not know the store ID (error 405). Use `list_stores` to find valid IDs |
| `not_stocked` | The store does not stock the item (error 404) |
| `store_error` | IKEA answered another error for this store, or gave no usable answer. The store may have the item: call again |
| `not_sold_here` | The item is not sold at this store (`inRange: false`) |
| `no_quantity` | IKEA gave no cash-and-carry quantity, as when the store is out of stock |
| `below_min_quantity` | The store has the item, but less than `minQuantity` |

`stores` is `[]` when no store asked has the item in stock. `leftOut` then says why for each one.

A left-out store also has `restocks` when IKEA expects more of the item there. They mean the same as in [`check_store_stock`](#check_store_stock). On 1 January 2027 the Burbank store was out of the white BILLY:

```json
{
  "storeId": "399",
  "storeLabel": "399 (Burbank, CA)",
  "reason": "no_quantity",
  "distanceKm": 15,
  "restocks": [{ "earliestDate": "2027-01-06", "latestDate": "2027-01-13", "quantity": 126, "reliability": "HIGH" }]
}
```

---

### `check_cart_availability`

Check whether all items in a shopping list are available in sufficient quantity at a single IKEA store.

**Input**
| param | type | default | required |
|---|---|---|---|
| `storeId` | string (2 to 5 digits) | — | yes |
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

`allSufficient` is `true` only when every item has `sufficient: true`. An item with `sufficient: false` also has `restocks` when IKEA expects more of it at the store, as in [`check_store_stock`](#check_store_stock). Items not stocked appear with `inStock: null` and a 404 error. An error for the store, such as 405 for an unknown `storeId`, is on every item.

---

### `find_best_store_for_cart`

Find the best store to buy several items in one trip. Ranks stores by how many cart items they have enough of, then by total stock.

**Input**
| param | type | default | required |
|---|---|---|---|
| `items` | array of `{ itemNo, quantity }` (1 to 20 items) | — | yes |
| `items[].itemNo` | string | — | yes |
| `items[].quantity` | integer (1 to 99) | `1` | no |
| `storeIds` | string[] (1 to 100) | — | one of `storeIds`, `near`, `countryCode` |
| `countryCode` | a code under [Supported countries](#supported-countries) | — | one of `storeIds`, `near`, `countryCode` |
| `near` | `{ latitude, longitude }` (numbers) | — | one of `storeIds`, `near`, `countryCode` |
| `nearestStores` | integer (1 to 20) | `5` | no |
| `maxDistanceKm` | number (> 0) | — | no |
| `maxResults` | integer (1 to 50) | `3` | no |

Every call needs a place, as for `find_best_store_for_item`: `storeIds` takes precedence, then `near`, then `countryCode`, and a call with none of them is an error. `near`, `nearestStores` and `maxDistanceKm` are explained under [Finding stores by place](#finding-stores-by-place).

**Output** for `{ "items": [{ "itemNo": "20522046", "quantity": 2 }, { "itemNo": "40477340", "quantity": 1 }], "storeIds": ["256", "149", "999"], "maxResults": 1 }`, captured from the 2.0.0 code on 3 December 2026. Store `999` does not exist:
```json
{
  "stores": [
    {
      "storeId": "256",
      "storeLabel": "256 (Etobicoke, ON, CA)",
      "allSufficient": true,
      "fulfilledCount": 2,
      "totalCount": 2,
      "items": [
        { "itemNo": "20522046", "quantity": 2, "inStock": 61, "sufficient": true },
        { "itemNo": "40477340", "quantity": 1, "inStock": 31, "sufficient": true }
      ]
    }
  ],
  "searched": 3,
  "leftOut": [
    { "storeId": "999", "storeLabel": "999", "reason": "unknown_store" }
  ]
}
```

`fulfilledCount` is the number of items with `sufficient: true`. An item with `sufficient: false` also has `restocks` when IKEA expects more of it at the store. Stores are sorted by `fulfilledCount`, highest first. Ties are broken by distance when `near` is given, then by total stock, highest first, then by `storeId`. With `near`, each row also has `distanceKm`.

`searched` and `leftOut` work as for `find_best_store_for_item`. This tool ranks every store that IKEA answers for, even one that has none of the items, so it leaves a store out only as `unknown_store` or `store_error`. Store `149` above was ranked too, but `maxResults` is 1.

---

### `check_delivery`

Check whether IKEA delivers items to homes in a country, and whether a customer can order them online and collect them.

**Input**
| param | type | default | required |
|---|---|---|---|
| `itemNos` | string[] (1 to 20) | — | yes |
| `countryCode` | a code under [Supported countries](#supported-countries) | — | yes |

**Output** for `{ "itemNos": ["20522046", "10270478"], "countryCode": "US" }` on 1 January 2027, one entry per item in the order of `itemNos`
```json
{
  "countryCode": "US",
  "items": [
    { "itemNo": "20522046", "sold": true, "homeDelivery": true, "clickCollect": true },
    { "itemNo": "10270478", "sold": true, "homeDelivery": false, "clickCollect": true }
  ]
}
```

This is IKEA's answer for the country as a whole. For Israel `homeDelivery` is `null`: IKEA says there that it delivers no item at all. It does not say whether IKEA delivers to an address, when, or for how much: the product's page does, at the `pipUrl` that `search_products` gives. `sold: false` means that IKEA does not sell the item in the country; item numbers differ by country. Any of the three is `null` when IKEA does not say. `clickCollect` is `null` in a country without click-and-collect.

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

Returns the top 3 stores by in-stock quantity across the mixed US/Canada subset in `stores`. Any store it asked and did not rank is in `leftOut` with the reason. To search more widely, pass `near` or `countryCode` instead of `storeIds`.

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

Returns, in `stores`, the top 3 Canada stores ranked by how many items they can fully supply. Use `check_cart_availability` to then verify exact quantities at the chosen store.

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
     searched 5; leftOut: 1358 (Hyundai Premium, Daejeon, KR) 132.8 km, not_sold_here

3. check_store_stock          { "itemNo": "00522047", "storeId": "522" }
   → 810, HIGH_IN_STOCK, salesLocations[0]: AISLE_AND_BIN, "Self serve furniture area", aisle "29", bin "00"
```

Results from real calls on 3 December 2026; step 2 is from the 2.0.0 code. The small store in Daejeon does not sell
the bookcase, so it is left out as `not_sold_here`. `compare_store_stock` with `"countryCode": "KR"` gives one row per
Korean store, and Daejeon's row has `inRange: false`.

### 7. United Kingdom: the white BILLY near central London

```
1. search_products            { "query": "billy", "countryCode": "GB", "size": 1 }
   → "BILLY" Bookcase, 80x28x202 cm, 55 GBP, itemNo 00263850; langCode defaults to "en"

2. find_best_store_for_item   { "itemNo": "00263850", "near": { "latitude": 51.51, "longitude": -0.13 }, "maxResults": 3 }
   → 702 (Oxford Street, London, GB) 1 km, 2 in stock
     642 (Hammersmith, London, GB) 7.1 km, 6 in stock
     141 (Wembley, London, GB) 10.3 km, 149 in stock
     searched 5; leftOut: none
```

Results from real calls on 3 December 2026; step 2 is from the 2.0.0 code. The two closest stores have few; Wembley, 10 km out, has
149. Ireland and Australia work the same way with `"countryCode": "IE"` or `"AU"`.

### 8. Germany: the BILLY near Berlin

```
1. search_products            { "query": "billy", "countryCode": "DE", "size": 2 }
   → "BILLY" Bücherregal, braun Nussbaumnachbildung, 80x28x202 cm, 59.99 EUR, itemNo 50508652; langCode defaults to "de"

2. find_best_store_for_item   { "itemNo": "50508652", "near": { "latitude": 52.52, "longitude": 13.405 }, "nearestStores": 5, "maxResults": 3 }
   → 421 (Tempelhof, Berlin, DE) 6.2 km, 35 in stock
     324 (Lichtenberg, Berlin, DE) 7.6 km, 18 in stock
     394 (Spandau, Berlin, DE) 12.9 km, 16 in stock
     searched 5; leftOut: none
```

Results from real calls to the 2.0.0 code on 3 December 2026. The first German result is the walnut-effect BILLY, so
names and colors come back in German. The other European countries work the same way, each in its own language.

### 9. Japan: the white BILLY near Tokyo

```
1. search_products            { "query": "billy", "countryCode": "JP", "size": 2 }
   → "BILLY ビリー" 本棚, ホワイト, 80x28x202 cm, 8999 JPY, itemNo 00522047; langCode defaults to "ja",
     and with { "langCode": "en" } the same item is named "BILLY" Bookcase, white, at the same 8999 JPY

2. find_best_store_for_item   { "itemNo": "00522047", "near": { "latitude": 35.6762, "longitude": 139.6503 }, "nearestStores": 5, "maxResults": 3 }
   → 448 (Kohoku, Tokyo, JP) 17.9 km, 29 in stock
     359 (Tachikawa, Tokyo, JP) 21.8 km, 47 in stock
     887 (Shin Misato, Tokyo, JP) 28.2 km, 33 in stock
     searched 5; leftOut: 1324 (Lalaport, Toyosu, JP) 13.1 km, not_sold_here;
              1176 (Bay Quarter, Yokohama, JP) 23.4 km, not_sold_here
```

Results from real calls to the 2.0.0 code on 3 December 2026. The two closest stores are small and do not sell the
bookcase, so they are left out as `not_sold_here`.

---

## Build and test

```bash
npm install
npm run build        # tsc → dist/
npm run typecheck    # type-check without emit
npm test             # unit tests
node smoke.mjs       # end-to-end stdio smoke test
```

`smoke.mjs` (`npm run smoke`) drives the built server over stdio against the live IKEA API, including the same steps for each country outside North America from one table of countries, and prints pass/fail lines to stdout. `smoke-http.mjs` (`npm run smoke:http`) makes two tool calls to the HTTP server, and checks its answers to a wrong path, a missing `Accept` header and a missing key.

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

Stateless — no session management. A request that you write yourself should send `Accept: application/json, text/event-stream`, as every MCP client does: the versions before `2026-07-28` need it.

Both transports serve MCP clients of protocol version `2026-07-28` and of the older versions `2024-10-07` to `2025-11-25` from the same tools.

## Deploy (HTTP transport)

Tested target: **Railway** (also works on Render, Heroku, or any Procfile-aware host).

```bash
# 1. build
npm install && npm run build

# 2. run (Procfile: web: node dist/http.js)
#    PORT is set automatically by the host
node dist/http.js
```

The `Procfile` in the repo root declares `web: node dist/http.js`. No environment variable is required:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | The port to listen on |
| `API_KEY` | none | The key that `/mcp` then requires, as `x-api-key: <key>` or as `Authorization: Bearer <key>` |
| `LISTEN_HOST` | every address of the machine | The address to listen on. With `127.0.0.1`, only programs on the same machine reach the server |
| `ALLOWED_ORIGIN_HOSTNAMES` | none | Host names whose web pages may call `/mcp`, separated by commas, such as `app.example.com` |

Endpoints after deploy:
- `POST /mcp` — MCP Streamable HTTP, for request bodies of up to 1 MB
- `GET /health` — returns `{"status":"ok"}`

> **Security note:** Set `API_KEY` to protect the `/mcp` endpoint. A request without the key gets 401. `/health` is always open. The server is read-only — no cart, order, or account operations are possible.
>
> ```bash
> API_KEY=your-secret node dist/http.js
> ```
>
> A web page can make its visitor's browser call a server on the visitor's own machine or network. `/mcp` therefore answers 403 to a request from a web page (one with an `Origin` header) unless the page is on `localhost` or its host is in `ALLOWED_ORIGIN_HOSTNAMES`. Those pages get the CORS headers that a browser needs to call `/mcp` from another origin. MCP clients that are not web pages send no `Origin` and are not affected.

## Connecting a remote MCP client (HTTP)

The address is `https://<your-host>/mcp`. When the server has an `API_KEY`, the client sends it as `x-api-key: <key>` or as `Authorization: Bearer <key>`.

**Claude Code.** Leave out `--header` for a server without a key.

```bash
claude mcp add --transport http ikea-mcp https://<your-host>/mcp --header "x-api-key: <key>"
```

To share the server with everyone who works on a project, put it in the project's `.mcp.json`. Claude Code reads the key from the environment of the person who runs it:

```json
{
  "mcpServers": {
    "ikea-mcp": {
      "type": "http",
      "url": "https://<your-host>/mcp",
      "headers": { "x-api-key": "${IKEA_MCP_KEY}" }
    }
  }
}
```

**Claude Desktop and claude.ai.** [Add a custom connector](https://claude.com/docs/connectors/custom/add-unlisted) with the address. For a server with a key, that page says under [Authenticate with request headers](https://claude.com/docs/connectors/custom/add-unlisted#authenticate-with-request-headers) how to enter it. Either of the two headers above works. Claude connects from Anthropic's servers, so yours has to be reachable from the internet. `claude_desktop_config.json` does not take an address: it is for servers that Claude Desktop starts itself, as in [Get started](#get-started).

**Claude API.** Pass the address as `url` and the key as `authorization_token` in [`mcp_servers`](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector).

**Manual / curl** (for debugging):
```bash
curl -X POST https://<your-host>/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

Keep the `Accept: application/json, text/event-stream` header. Without it, the MCP SDK rejects a request of a protocol version before `2026-07-28`, such as the one above, with a `-32000` error. A `2026-07-28` request works without it.

## Store IDs

Store metadata (ID → label) lives in `src/data/stores.ts`. Every store is in IKEA's public store list for its country, and each one answered the stock API when it was added. Most were added with `node scripts/audit-catalog.mjs --probe`; the first US, Canada and Norway stores were checked by hand against their `ikea.com/<country>/<lang>/stores/` pages.

Confirmed compatible `storeId` formats:
- Standard 3-digit: `"399"` (Burbank, CA, US), `"921"` (Brooklyn, NY, US), `"216"` (Calgary, AB, CA)
- Leading-zero 3-digit: `"026"` (Canton, MI, US), `"039"` (Montreal, QC, CA)
- 4-digit: `"1129"` (Syracuse, NY, US)

Norwegian IDs use the same 3-digit formats, e.g. `"095"` (Furuset, Oslo, NO) and the leading-zero `"007"` (Sørlandet, Kristiansand, NO).

Outside the US and Canada, a label follows IKEA's own store name: "IKEA Seoul - Goyang" is `"522"` (Goyang, Seoul, KR), the small store "IKEA Daejeon - Hyundai Premium" is `"1358"` (Hyundai Premium, Daejeon, KR), and "IKEA Belfast", a name with no " - ", is `"113"` (Belfast, GB). Japan's labels come from IKEA's English store list, so "IKEA Tokyo - Bay" is `"447"` (Bay, Tokyo, JP). Where IKEA's list has the name of a company, as in the Gulf and Southeast Asia, or a name in Chinese, the label has the name of the place in Latin letters: `"218"` (Festival City, Dubai, AE) and `"802"` (Siyuanqiao, Beijing, CN).

A `storeId` that is not 2 to 5 digits is refused before IKEA is asked. For one that IKEA does not know, the stock tools give a 405 error in the `errors` array, and the ranking tools the reason `unknown_store`.

## Item numbers

`itemNo` fields accept several formats — all are normalised to 8 digits internally:

| Input | Normalised |
|---|---|
| `"20522046"` | `"20522046"` |
| `"522132"` | `"00522132"` |
| `"005.221.32"` | `"00522132"` |
| `"5-221-32"` | `"00522132"` |

6- and 7-digit inputs are left-padded to 8 digits. 8- and 9-digit inputs are kept as-is. Values outside 6–9 digits after stripping are rejected.

Item numbers are per market, so search with the country you intend to shop in. Some numbers are shared: the white BILLY `20522046` is sold in the US, France, Italy, Spain, Portugal, Mexico, Colombia, the Middle East and Morocco.

When a store's market does not sell an item, the stock tools answer in one of two ways (measured on 3 December 2026 and 1 January 2027):

- `inRange: false`, in Europe, Mexico, Chile, the Middle East and Morocco, for an item from the US or from another of these markets.
- A 404 "item not stocked at this store" error: in South Korea, Australia, New Zealand, China, India and Southeast Asia for a US or a European item, in Colombia for a European one, in Japan for every foreign item tried (US, European, Korean and Australian), and in the European countries for a Korean, Japanese or Australian item.

## Supported countries

| Country | Code | Stores | Default search language |
|---|---|---|---|
| United States | `US` | 61 | English (`en`) |
| Canada | `CA` | 16 | English (`en`) |
| Norway | `NO` | 8 | Norwegian (`no`) |
| South Korea | `KR` | 6 | Korean (`ko`) |
| United Kingdom | `GB` | 26 | English (`en`) |
| Ireland | `IE` | 2 | English (`en`) |
| Australia | `AU` | 10 | English (`en`) |
| Germany | `DE` | 55 | German (`de`) |
| France | `FR` | 38 | French (`fr`) |
| Italy | `IT` | 25 | Italian (`it`) |
| Sweden | `SE` | 22 | Swedish (`sv`) |
| Spain | `ES` | 23 | Spanish (`es`) |
| Netherlands | `NL` | 13 | Dutch (`nl`) |
| Poland | `PL` | 13 | Polish (`pl`) |
| Denmark | `DK` | 6 | Danish (`da`) |
| Finland | `FI` | 6 | Finnish (`fi`) |
| Japan | `JP` | 12 | Japanese (`ja`) |
| Czechia | `CZ` | 4 | Czech (`cs`) |
| Austria | `AT` | 8 | German (`de`) |
| Belgium | `BE` | 8 | Dutch (`nl`) |
| Switzerland | `CH` | 10 | German (`de`) |
| Portugal | `PT` | 6 | Portuguese (`pt`) |
| Hungary | `HU` | 3 | Hungarian (`hu`) |
| Slovakia | `SK` | 1 | Slovak (`sk`) |
| Slovenia | `SI` | 1 | Slovenian (`sl`) |
| Croatia | `HR` | 1 | Croatian (`hr`) |
| Serbia | `RS` | 1 | Serbian (`sr`) |
| Romania | `RO` | 4 | Romanian (`ro`) |
| Estonia | `EE` | 1 | Estonian (`et`) |
| Latvia | `LV` | 1 | Latvian (`lv`) |
| Lithuania | `LT` | 1 | Lithuanian (`lt`) |
| India | `IN` | 8 | English (`en`) |
| China | `CN` | 34 | Chinese (`zh`) |
| Singapore | `SG` | 3 | English (`en`) |
| Malaysia | `MY` | 5 | English (`en`) |
| Thailand | `TH` | 3 | Thai (`th`) |
| Philippines | `PH` | 2 | English (`en`) |
| New Zealand | `NZ` | 1 | English (`en`) |
| Mexico | `MX` | 3 | Spanish (`es`) |
| Chile | `CL` | 2 | Spanish (`es`) |
| Colombia | `CO` | 3 | Spanish (`es`) |
| United Arab Emirates | `AE` | 4 | English (`en`) |
| Saudi Arabia | `SA` | 5 | English (`en`) |
| Kuwait | `KW` | 2 | English (`en`) |
| Qatar | `QA` | 1 | English (`en`) |
| Bahrain | `BH` | 1 | English (`en`) |
| Oman | `OM` | 1 | English (`en`) |
| Jordan | `JO` | 1 | English (`en`) |
| Egypt | `EG` | 2 | English (`en`) |
| Morocco | `MA` | 2 | French (`fr`) |
| Israel | `IL` | 5 | Hebrew (`he`) |
| **All** | | **480** | |

A search uses the country's default language unless you pass `langCode`. Pass `"langCode": "en"` for English product
names where the country's IKEA site has an English version; the prices and item numbers stay the same. On 3 December 2026
Norway, South Korea, Japan, Germany and Sweden answered in English, and France and Italy answered that they have no English site.
Czechia answered in English on 29 December 2026. On 1 January 2027 so did Austria, Belgium, Switzerland, Portugal, Estonia,
Latvia, Lithuania, China, Thailand, Mexico and Morocco. Hungary, Slovakia, Slovenia, Croatia, Serbia, Romania, Chile,
Colombia and Israel have no English site.

Use `list_stores` to get the current catalog. Every store in it answered the stock API when it was added, and a weekly job checks the catalog against IKEA's store lists. To add a store or a country, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Rate limits & reliability

- A country-wide `compare_store_stock`, `find_best_store_for_item` or `find_best_store_for_cart` sends IKEA **one request**, and one more for each store that the answer leaves out. When IKEA refuses or does not answer that request, the tool asks store by store. After a 429 it does not: IKEA then wants fewer requests.
- Requests to single stores are capped at **10 concurrent** outbound requests.
- `fetchJson` retries **once** after 500 ms on 5xx, 429, or network errors. 404 and 405 are not retried (they are semantic responses, not transient failures).
- A `Retry-After` header in seconds is respected for 5xx and 429 responses. When it asks for a longer wait than the call has left, there is no retry.
- A tool call gives IKEA **30 seconds** in all. A tool that asks many stores then answers with the stores it has, and names the others. When the client cancels the call, the tool asks IKEA about no more stores. A client of a protocol version before `2026-07-28` can cancel over stdio only.
- Do not use in high-frequency loops — the upstream IKEA API has no published rate limit but will block repeated bursts.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `405` in `errors` | IKEA does not know the `storeId`. Use `list_stores` to find valid IDs |
| `404` in `errors` | Item not stocked at that store |
| `0` in `errors`, or `store_error` in `leftOut` | IKEA gave no usable answer for that store. Call again, or ask for that store alone |
| `inRange: false`, empty `errors` | Item not sold at that store or in that market — search with the matching `countryCode` |
| `find_best_store_for_item` returns `"stores": []` | No store asked could be ranked. `leftOut` gives each store's reason, such as `not_sold_here` or `below_min_quantity`. With `"searched": 0`, no store is within `maxDistanceKm` |
| `Say where to look` error from a ranking tool | The call had none of `near`, `countryCode` and `storeIds`. Pass one; the tools never search every store |
| `restocks: []` | IKEA sent no planned delivery of the item to that store. It usually sends none for an item in stock |
| `salesLocations: []` | The product is a set, and `parts` has the places. Or IKEA named no place in the store, or the row is an error row or an `inRange: false` row |
| Slow `countryCode` query | IKEA refused the one request for the whole country, and the tool asks store by store (capped at 10 concurrent) |
| `must be an item number of 6 to 9 digits` error | The call passed a product name, or a number of another length, as `itemNo`. Pass the `itemNo` that `search_products` gives; see [Item numbers](#item-numbers) |
| `is not one of the stores that list_stores` error | `get_store_hours` has to know the country of a store, so it takes only the stores that `list_stores` gives |
| `must be a store ID in digits` error | The call passed a city or a store name as `storeId`. Pass the ID, such as `026`, that `list_stores` or `find_nearby_stores` gives |
| The price is lower than the one in the store | `membersOnly: true` in `salesPrice`: only IKEA Family members pay `amount`. Everyone else pays `regularAmount` |
| The color you want is not in the `search_products` items | IKEA shows one item for each product. Its other colors, with their `itemNo`, are in the item's `variants`. IKEA lists at most six there: when `numberOfVariants` is higher, add the color to the query, which may find it |
| `IKEA has no item` error from `get_product_details` | Item numbers differ by country. Find the item with `search_products` and the same `countryCode` |
