# Changelog

Notable changes to ikea-mcp. Versions follow [semantic versioning](https://semver.org/): a result's existing keys
and meaning do not change within a major version.

## Unreleased

### Added

- **A file that Claude Desktop installs with a double click.** Each release has `ikea-mcp.mcpb`, which needs no Node.js and no
  config file.
- **33 more countries, with 134 stores: 51 countries and 480 stores in all.** Austria, Belgium, Switzerland, Portugal, Hungary,
  Slovakia, Slovenia, Croatia, Serbia, Romania, Estonia, Latvia, Lithuania, India, China, Singapore, Malaysia, Thailand, the
  Philippines, New Zealand, Mexico, Chile, Colombia, the United Arab Emirates, Saudi Arabia, Kuwait, Qatar, Bahrain, Oman,
  Jordan, Egypt, Morocco and Israel. Each store answered the stock API.
- **`search_products` can search one store and one price range.** `storeId` leaves only products that the store has in stock,
  `minPrice` and `maxPrice` are in the currency of the country, and `sortBy` puts the lowest or the highest price, the newest
  or the most popular product first.
- **`get_store_hours` says when a store is open**, day by day from today, with its holidays and special hours, and gives its
  address. The stock tools also answer for a closed store: on 1 January 2027, 264 of the 480 stores were closed.
- **`check_delivery` says whether IKEA delivers items to homes in a country**, and whether a customer can order them online
  and collect them. It is a yes or no for the country, not for an address.
- **The ranking and shopping list tools say when IKEA expects more.** A store that `find_best_store_for_item` leaves out for
  having too few, and an item that `find_best_store_for_cart` or `check_cart_availability` finds too few of, now has
  `restocks` when IKEA has planned a delivery to the store.

### Fixed

- **A list that names an item twice gets an answer.** IKEA refuses such a request, and `check_multi_item_stock`,
  `check_cart_availability` and `find_best_store_for_cart` failed with "The IKEA API may be unavailable". The two shopping list
  tools now add the quantities up and answer one row for the item.
- **A price that only IKEA Family members pay says so.** `search_products` and `get_product_details` gave it as if everyone
  paid it: 80,000 won for the white BILLY in South Korea, where a shopper without the free membership pays 89,900. Its
  `salesPrice` now also has `membersOnly: true`, `regularAmount` and `validTo`. `amount` is the same number as before.
- **A set says where in the store its parts are.** `check_store_stock`, `check_multi_item_stock` and `compare_store_stock`
  answered `"salesLocations": []` for every set, such as a bed with its slats or a wardrobe with its doors, and about half
  of IKEA's furniture is sets. Their rows now have `parts`, with the item number and the `salesLocations` of each part.
- **A price that is an offer to everyone says when it ends.** Its `salesPrice` has `validTo`, and `regularAmount` for the
  price without the offer.
- **`lowerInStore: true` in `salesPrice`** says that `amount` is the online price and IKEA's stores ask less.

### Changed

- **A search of a whole country sends IKEA one request**, not one for each store: one in place of 61 for the US. The answers
  are the same. On 1 January 2027 all 2,087 rows, for up to five items at each of the 480 stores, were equal to what the
  stores answer one by one.
- **A search near a border can find stores of a country that is new here**, such as Salzburg in Austria for a place near
  Munich. Item numbers differ by country, so pass `countryCode` with `near` to stay in one country.
- **The descriptions of four tools no longer list the countries.** The `countryCode` argument of each lists them already.

## 2.3.1

### Fixed

- **The tools that take a store ID work with llama.cpp from before build b10533 (August 2026) again.** 2.3.0 listed the
  form of a store ID as `\d{2,5}`, and those builds cannot read `\d`. What happened then depended on the chat template of
  the model. With that of Qwen3, build b10532 refused every chat request that offered one of these six tools: "failed to
  parse grammar". The form is now listed as `[0-9]{2,5}`.
- **The tool list says that an item number has 6 to 9 digits.** It gave no limit before, and the error said 8 or 9. The
  error now says 6 to 9 too, and that `search_products` gives the numbers.
- **`search_products` and `get_product_details` list `countryCode` in capital or small letters.** The server takes `us`,
  but the list in 2.3.0 allowed only capital letters, so a client that checks arguments against it could refuse `us`.
- **Over HTTP, broken JSON in an otherwise valid request answers 400** with the JSON-RPC code `-32700`. It answered 500
  before.
- **Over HTTP, a body over 1 MB answers 413.** The server cut the connection without an answer before. A client that is
  still sending can still see only the cut connection.
- **Over HTTP, a letter outside ASCII, such as `ü`, arrives whole when its bytes come in two chunks.** It arrived broken
  before.

## 2.3.0

The first release since 2.1.0. Version 2.2.0 was prepared but never published; its changes, listed under 2.2.0 below,
ship here.

### Added

- **Clients of MCP protocol version `2026-07-28` can connect**, over stdio and HTTP. Clients of the older versions
  connect as before and get the same tools and answers.
- **Structured answers.** Every tool gives its answer as `structuredContent` too, and lists the shape as `outputSchema`,
  so a program can use an answer without parsing text. Clients of versions before `2026-07-28` get the two answers that
  are lists as `{ "result": [...] }` there.
- **Instructions for the model.** The server tells the client's model which tool answers which question, and which
  countries have stores. Every argument of every tool has a description.
- **The server has a title**, and each tool lists its title where clients since `2025-06-18` look for it first.
- **A client of protocol version `2026-07-28` may keep the list of tools for an hour**, and need not ask for it each time
  it connects.
- **Czechia.** `countryCode` takes `CZ` in every tool, and `near` finds its four stores: `178` (Zlicin, Praha), `278`
  (Brno), `309` (Ostrava) and `408` (Cerny Most, Praha). The catalog has 346 stores in 18 countries.
  For a place near the Czech border, the closest stores can now be Czech. The five closest to Dresden include two in
  Praha, and no longer two in Berlin. Pass `countryCode` to stay in one country.
  Thanks to [slenky](https://github.com/slenky) ([#43](https://github.com/taejin5314/ikea-mcp/pull/43)).
- **Search in Czech.** `search_products` and `get_product_details` answer Czechia in Czech (`cs`) with prices in CZK.
  Pass `"langCode": "en"` for English product names.
- **The HTTP server also takes its key as `Authorization: Bearer <key>`**, the only way that some clients can send one,
  such as the Claude API. The answer to a request without the key says how to send it.
- **A setting for the address that the HTTP server listens on.** With `LISTEN_HOST=127.0.0.1`, other computers on the
  network cannot reach it.
- **Web pages can call the HTTP server**, when they are on `localhost` or on a host named in the new setting
  `ALLOWED_ORIGIN_HOSTNAMES`. `/mcp` answers them with the CORS headers that a browser asks for.

### Changed

- **The server runs on version 2 of the MCP TypeScript SDK, and on zod 4.** An install brings in 7 packages instead of
  98, but downloads 3.9 MB instead of 2.9 MB.
- **The error for a wrong argument is worded differently.** It says `size: Too big: expected number to be <=50` instead of
  `size: Number must be less than or equal to 50`.
- **The text of an answer is JSON without line breaks and indentation**, a third shorter for a model to read. Its keys and
  values are as before.
- **Every tool lists the limits of its arguments**, such as 1 to 50 for the `maxResults` of `find_best_store_for_item`, so
  a client can keep to them. Most limits were only known from the error.
- **A store ID that is not 2 to 5 digits is refused, and so is a two-character country or language code that is not two
  letters**, such as `U1` in `search_products`. The error says what to pass. Such a value went into the address of the
  request to IKEA before.
- **`find_best_store_for_item` and `find_best_store_for_cart` take 1 to 100 `storeIds`.** There was no limit, and an
  empty list answered that no store was searched, even with a `countryCode`.
- **`check_store_stock` no longer lists `countryCode`**, which never had an effect. A call may still pass it, with any
  value.
- **Over stdio, a request still running when the client closes stdin is not answered.** The SDK now takes a closed
  stdin as the client leaving. A script that pipes requests in must keep stdin open until it has read the answers.
- **Some malformed requests get another error.** A `tools/call` with no tool name, or with the name of a tool that does
  not exist, answers `-32602` instead of `-32603`. Over HTTP, a JSON object that is not a JSON-RPC message answers code
  `-32600` instead of `-32700`, and an empty list (`[]`) answers status 400 instead of 202.
- **With an `API_KEY` set, an address that does not exist on the HTTP server answers 404 without the key too.** It
  answered 401 before.
- **A search in Czechia answers in Czech.** 2.1.0 took `CZ` in `search_products` and `get_product_details` and used
  `en`, as for every country outside the catalog. Pass `"langCode": "en"` to get the English answer.

### Fixed

- **One store that IKEA does not answer for no longer fails the whole answer.** `compare_store_stock`,
  `find_best_store_for_item` and `find_best_store_for_cart` answered an error when the request for one store failed or
  timed out, even with 60 other stores answered. The ranking tools now put that store in `leftOut` with the reason
  `store_error`, and `compare_store_stock` gives it a row with the new error code `0`. The call still fails when IKEA
  answers for none of the stores, or for none of the first ten.
- **`check_cart_availability` and `check_multi_item_stock` no longer say that no item is stocked when IKEA answers an
  error for the store.** Every item now carries IKEA's own error. Only that of an unknown store (405) was passed on
  before, and `check_cart_availability` left out its `details`.
- **A cancelled call stops asking IKEA.** A tool that asks many stores went on to the last one after the client
  had cancelled the call. A client of a version before `2026-07-28` can cancel over stdio only.
- **A tool call ends after 30 seconds.** Nothing limited the whole call before, and a `Retry-After` of two minutes from
  IKEA made it wait two minutes.
- **Another site's web page can no longer call the HTTP server through a visitor's browser.** The MCP specification
  requires this check, and the server did not have it. `/mcp` now answers 403 to a request with an `Origin` header,
  unless the page is on `localhost` or its host is in `ALLOWED_ORIGIN_HOSTNAMES`. Other MCP clients send no `Origin` and
  connect as before.
- **`GET` and `DELETE` on `/mcp` answer 405 instead of 404**, as the MCP specification asks. The official client reported
  `Failed to open SSE stream: Not Found` on every connection. `PUT`, `PATCH` and `HEAD` answer 405 too.

## 2.2.0

Prepared but never published; these changes ship in 2.3.0.

### Added

- **How many other colors a product has.** IKEA lists at most six of a product's other colors, and nothing in the answer
  said that there were more. Each item of `search_products`, and the answer of `get_product_details`, now has
  `numberOfVariants`, IKEA's count of all of them. When it is higher than the length of `variants`, the list and its
  prices are not complete. Reported in [#33](https://github.com/taejin5314/ikea-mcp/issues/33).
- **The store in Sant Pere de Ribes, Spain** (`1346`), which opened on 15 December 2026. The catalog has 342 stores.
- **How many products a search left out.** `search_products` answers `unreadable`, the number of products on the page
  that lack a field the server needs, such as the price. It is `0` for a usual page.

### Fixed

- **One product without a photo no longer fails a whole search.** IKEA can list a new product before it has a photo of
  it, and `search_products` then answered an error for the page. The product is now in the answer with `imageUrl`
  `null`, and so are the results around it. `get_product_details` answers such a product too. Reported in
  [#32](https://github.com/taejin5314/ikea-mcp/issues/32).
- **One product the server cannot read no longer fails a whole search.** `search_products` answers the others and counts
  it in `unreadable`, and `get_product_details` answers the item it was asked for. When the server can read none of the
  products, both still fail with an error that names the changed field.

## 2.1.0

### Added

- **A product's other colors.** Each item of `search_products`, and the answer of `get_product_details`, has
  `variants`: one entry for each other color IKEA lists for the product, in IKEA's order, with its `itemNo`,
  `designText`, `measureText` and `salesPrice`. It is `[]` when IKEA lists none. IKEA sometimes lists another
  version there too, such as a dresser with a glass top.

### Fixed

- **A color hidden under another color.** IKEA shows one result for each product and lists its other colors under
  it, and `search_products` dropped that list. On 3 December 2026 a search in Germany for "BILLY Bücherregal weiß"
  with `size: 50` answered 48 items, and none was the white 80x28x202 cm BILLY `00263850`. IKEA had listed it as a
  color of the walnut-effect `50508652`. It is now in that item's `variants`.
- **An item number from another country gets its own message.** `get_product_details` answered
  `item not found: 00522047` for `DE` and said that the IKEA API may be unavailable. It now says that IKEA has no
  item `00522047` for `DE`, that item numbers differ by country, and to find the item with `search_products` and
  the same `countryCode`.

### Notes

- A `search_products` answer is longer, because most products have two to six `variants`. On eight live searches
  on 3 December 2026 its text grew 1.4 to 2.7 times.

## 2.0.0

### Breaking

- **The ranking tools need a place.** `find_best_store_for_item` and `find_best_store_for_cart` reject a call that
  has none of `near`, `countryCode` and `storeIds`. Until 1.13.0 such a call asked every store in the catalog. Item
  numbers differ by country, so most of those answers were noise, and the catalog now has 341 stores. To migrate,
  pass `near` (a latitude and longitude), a `countryCode`, or the `storeIds` to compare.
- **The ranking tools answer an object.** The result is `{ stores, searched, leftOut }`, where 1.13.0 answered an
  array. `stores` is that array, with the same rows in the same order. To migrate, read `stores` from the result.

### Added

- **Why a store is not in the ranking.** `searched` is the number of stores the tool asked. `leftOut` has one entry
  for each store it asked and did not rank, with a `reason`: `unknown_store`, `not_stocked`, `store_error`,
  `not_sold_here`, `no_quantity` or `below_min_quantity`. With `near`, an entry carries `distanceKm`.
  `find_best_store_for_cart` ranks every store that answers, so it leaves out only `unknown_store`.
- **Ten more countries: Germany, France, Italy, Sweden, Spain, the Netherlands, Poland, Denmark, Finland and
  Japan.** `countryCode` takes `DE`, `FR`, `IT`, `SE`, `ES`, `NL`, `PL`, `DK`, `FI` and `JP` in every tool, and
  `near` finds their stores. The catalog has 341 stores in 17 countries: 55 in Germany, 38 in France, 25 in Italy,
  22 in Sweden, 22 in Spain, 13 in the Netherlands, 13 in Poland, 6 in Denmark, 6 in Finland and 12 in Japan, next
  to the 129 that 1.13.0 had.
- **Search in each country's language.** `search_products` and `get_product_details` default to `de`, `fr`, `it`,
  `sv`, `es`, `nl`, `pl`, `da`, `fi` and `ja`. Pass `"langCode": "en"` for English names where the country's site
  has an English version.

### Changed

- **A search in a newly supported country answers in that country's language.** 1.13.0 took any two-letter
  `countryCode` in `search_products` and `get_product_details` and used `en` outside its seven countries, so a call
  for `DE`, `SE` or `JP` answered in English. It now answers in German, Swedish or Japanese. Pass
  `"langCode": "en"` to get the English answer.
- **A country and language IKEA has no site for gets its own message.** `search_products` and
  `get_product_details` answered `HTTP 404` for a pair such as `FR` with `en`, or for `UK`. They now say that IKEA
  has no site for that `countryCode` and `langCode`, and for `UK` that the United Kingdom is `GB`.

### Notes

- The labels of the 129 stores that 1.13.0 had are unchanged. A new label follows IKEA's store name, as in 1.13.0.
- Japan's labels come from IKEA's English store list, so `447 (Bay, Tokyo, JP)` is "IKEA Tokyo - Bay".
- An item number from another country answers `inRange: false` at some stores and a 404 error at others. The
  ranking tools report these as `not_sold_here` and `not_stocked`, and the README's Item numbers section says which
  markets answer which. Search with the country you shop in.

## 1.13.0

### Added

- **Four more countries: South Korea, the United Kingdom, Ireland and Australia.** `countryCode` takes `KR`, `GB`,
  `IE` and `AU` in every tool, and `near` finds their stores. The catalog has 129 stores: 6 in South Korea, 26 in
  the United Kingdom, 2 in Ireland and 10 in Australia, next to 61 in the US, 16 in Canada and 8 in Norway.
- **Search in the country's language.** `search_products` and `get_product_details` answer South Korea in Korean
  (`ko`) with prices in KRW. Pass `"langCode": "en"` for English product names.
- **IKEA Østfold** (Norway, store `1352`), a small store that answers for small items.

### Notes

- The label of a new store follows IKEA's store name: "IKEA Seoul - Goyang" is `522 (Goyang, Seoul, KR)` and
  "IKEA Belfast" is `113 (Belfast, GB)`. The labels of the stores that 1.12.0 had are unchanged.
- A US item number checked at a store in South Korea or Australia answers a 404 error, "item not stocked at this
  store", where the other countries answer `inRange: false`. Search with the country you shop in.
- A ranking call with no `storeIds`, `near` or `countryCode` asks all 129 stores. Pass one of the three.

## 1.12.0

### Added

- **Size and color in search results.** Each item of `search_products` carries `designText` and `measureText`, the
  two fields `get_product_details` already returns, so a model can tell variants of one product apart.
- **Where an item is in the store, and when more arrives.** Rows of `check_store_stock`, `compare_store_stock` and
  `check_multi_item_stock` carry `salesLocations` (aisle and bin, or the department) and `restocks` (the deliveries
  IKEA plans). Both are `[]` when IKEA sends nothing.
- **IKEA Sarasota** (US, store `1244`). The catalog has 84 stores, 61 of them in the US.

### Fixed

- **A product with no reviews no longer fails a search.** IKEA leaves `ratingValue` and `ratingCount` out of such a
  product. Since 1.11.0 the response check rejected the whole `search_products` or `get_product_details` call. Both
  keys now answer `null`.

## 1.11.0

### Changed

- **A changed IKEA stock response is reported.** The stock tools check the shape of IKEA's stock response. When a
  field the server reads is missing or has another type, the call comes back as a result marked `isError` that says
  IKEA's response changed and names the field. It used to answer `quantity: null` and `availableForCashCarry: false`,
  which looked like "not in stock".

- **A changed IKEA search response is reported.** `search_products` and `get_product_details` check the shape of
  IKEA's search response. When a field the server reads is missing or has another type, the call comes back as a
  result marked `isError` that says IKEA's response changed and names the field. It used to answer `undefined`
  prices or names, or fail with a vague upstream error.

## 1.10.0

The first release since 1.6.2. Versions 1.7.0, 1.8.0 and 1.9.0 were prepared but never published; their changes,
listed under 1.9.0 below, ship here.

### Added

- **`maxDistanceKm`** on `find_best_store_for_item` and `find_best_store_for_cart`: with `near` it leaves out stores
  farther than that, as `find_nearby_stores` already does. With no store in range they return an empty list without
  calling IKEA. `maxDistanceKm` without `near` or `storeIds` is rejected as invalid input.

## 1.9.0

Prepared but never published; these changes ship in 1.10.0. Versions 1.7.0 and 1.8.0 were not published either,
and their changes are listed here.

### Added

- **Norway.** `countryCode: "NO"` on the stock tools, seven Norwegian stores, and Norwegian as the default search
  language for that country. Thanks to [@georglundesgaard](https://github.com/georglundesgaard)
  ([#1](https://github.com/taejin5314/ikea-mcp/pull/1)).
- **Finding stores by place.** `find_nearby_stores` returns the stores closest to a latitude and longitude.
  `find_best_store_for_item` and `find_best_store_for_cart` accept `near` and `nearestStores`: they search only the
  closest stores, add `distanceKm` to each row and rank nearer stores first
  ([#6](https://github.com/taejin5314/ikea-mcp/pull/6)).
- **`inRange`** on stock rows: `false` means the item is not sold at that store or in that market, which used to
  look the same as "unknown" ([#1](https://github.com/taejin5314/ikea-mcp/pull/1)).
- **Ten small-format stores**: San Francisco, Rockwall, Pharr, Chantilly, Scottsdale, Huntsville, Webster, Culver
  City and Tulsa in the US, and London in Canada. The catalog is now 83 stores
  ([#7](https://github.com/taejin5314/ikea-mcp/pull/7)).
- **Tool annotations**: every tool is listed with a title and `readOnlyHint`
  ([#4](https://github.com/taejin5314/ikea-mcp/pull/4)).

### Changed

- **Errors are tool results.** Invalid arguments, upstream failures and timeouts come back as a result marked
  `isError` with a sentence that names the field to fix. They used to reach the client as JSON-RPC `-32603`
  ([#4](https://github.com/taejin5314/ikea-mcp/pull/4)).
- **Requests time out.** Every request to IKEA is abandoned after 10 seconds
  ([#4](https://github.com/taejin5314/ikea-mcp/pull/4)).
- **`langCode` defaults to the country's language** on `search_products` and `get_product_details` when omitted
  ([#1](https://github.com/taejin5314/ikea-mcp/pull/1)).
- The server reports its package version in `serverInfo` instead of `1.0.0`
  ([#3](https://github.com/taejin5314/ikea-mcp/pull/3)).
- With no `storeIds`, `countryCode` or `near`, the ranking tools search every catalog store, which now includes
  Norway and the small-format stores. Pass `near` or `countryCode` to keep a search local.

### Fixed

- `check_cart_availability` threw `Cannot read properties of undefined (reading 'quantity')` for an item not sold
  at the store. It now returns `inStock: null, sufficient: false, inRange: false`
  ([#1](https://github.com/taejin5314/ikea-mcp/pull/1)).

### Removed

- Store 508 (Memphis) from the catalog: IKEA's stock API reports it as inactive
  ([#7](https://github.com/taejin5314/ikea-mcp/pull/7)).

### Project

- CI on Node 20 and 22, a daily smoke test against the live API and a weekly audit of the store catalog, each
  opening an issue when it fails.
- `CONTRIBUTING.md`, and scripts to audit the catalog and regenerate store coordinates.

## 1.6.2 and earlier

See the [commit history](https://github.com/taejin5314/ikea-mcp/commits/v1.6.2).
