# Contributing

Thanks for helping. This server depends on unofficial IKEA endpoints, so the most useful contributions are the ones
that keep it correct: a store that opened or closed, a country that is missing, a response shape that changed.

## Setup

```bash
npm ci
npm run typecheck
npm test          # unit tests, no network
npm run build
npm run smoke     # the built server against the live IKEA API
```

CI runs the first four on Node 20, 22 and 24. It also installs the package in an empty folder and runs the official MCP
conformance suite against it. The smoke test runs once a day on `master`, not in CI.

## Adding or removing a store

The store catalog is `src/data/stores.ts`. It is edited by hand, because a store's label is part of what the tools
return and should not change by accident.

1. Run `node scripts/audit-catalog.mjs`. It compares the catalog with IKEA's public store list for each country
   and prints what is missing or stale, with a ready-to-paste record for each missing store.
2. Check each missing store against the stock API before adding it: `npm run build`, then
   `node scripts/audit-catalog.mjs --probe`. It searches the country for three items and sends one stock request per
   missing store. A store that answers a quantity for at least one item goes in. For a store where none does, it
   prints the line to paste into `EXCLUDED` in the audit script, with the reason and the date.
3. Edit `src/data/stores.ts`. Keep the records in store-ID order within their country, and note the change in the
   comment at the top of the file.
4. Run `node scripts/update-store-coordinates.mjs` to regenerate `src/data/store-coordinates.ts`.
5. Update the counts in `test/unit.test.ts` and `README.md`, and the `ADDED_SINCE_V162` / `REMOVED_SINCE_V162`
   lists in the label test. That test freezes every label that existed in v1.6.2.

## Adding a country

The [South Korea pull request](https://github.com/taejin5314/ikea-mcp/pull/22) is the template.

1. `src/data/countries.ts`: add the country code and its default search language, the country's own language. The
   input schemas and the tool descriptions are built from this file.
2. `scripts/feeds.mjs`: add the locale path of that country's ikea.com site to `FEEDS`, for example `KR: "kr/ko"`. The
   store list at that path gives the labels, so pick a site whose store names use the Latin alphabet: Japan's
   `jp/ja` list names stores in Japanese, so `FEEDS` has `JP: "jp/en"` while the default search language stays `ja`.
   Some lists have no such names at any path: China's are in Chinese, and a franchise can list its stores under the name
   of its company. Take those labels from the store's page or its address.
3. `npm run build`, then `node scripts/audit-catalog.mjs --probe`. It prints a record for each store, with the label
   taken from IKEA's store name ("IKEA Seoul - Goyang" is name `Goyang`, city `Seoul`), and what the stock API
   answered there. Read each record before you paste it: the rule cannot tell a hyphenated city from a city and a
   store name, so "IKEA Clermont - Ferrand" prints name `Ferrand`, city `Clermont`, and the catalog has city
   `Clermont-Ferrand`. Paste the records of the stores that answer into `src/data/stores.ts` under a heading for the
   country, in store-ID order, and note the probe in the comment at the top of the file. For a store that answers no
   quantity, paste the `EXCLUDED` line the probe prints into `scripts/audit-catalog.mjs`.
4. `node scripts/update-store-coordinates.mjs`.
5. Tests: the country's store count and one or two labels, its default language and its box in the coordinate test,
   and the store totals in the `list_stores` test with no filter, which are fixed numbers on purpose so that a deleted
   record fails. Do not list every store ID.
   The tests for the schema enums, the tool descriptions and the catalog partition already cover every country.
6. `smoke.mjs`: a row in the `COUNTRIES` table, with the locale path from `FEEDS`, an item found by searching that
   country, and what a store there answers for the US item `20522046` (`foreign`). If the country sells that item, the
   row names a foreign item of its own in `foreignItem` (France, Italy and Spain use `00263850`).
7. README: a row in the Supported countries table, the store total wherever it appears (search for the old number),
   Item numbers if the stock API answers a foreign item in a way it does not list yet, and, if you want, an example
   from a real call. Nothing else in the README lists countries; the tool reference points to the table.

Item numbers are per market. Use an item found by searching with the new country's code, not a US one.

## Changing a tool

- The zod schema of a tool's arguments is in `src/schemas/index.ts`, and that of its answer in `src/schemas/outputs.ts`.
  `defineTool` makes the JSON schemas that the tool lists from them, so write limits, defaults and descriptions there.
- `INSTRUCTIONS` in `src/server.ts` tells the model which tool to use for what. Some clients show it before any tool, so
  change it when a tool changes what it is for.
- A handler may throw. `callTool` in `src/server.ts` turns anything thrown into a result marked `isError`, so
  write the message for the model that will read it.
- Do not change the keys or meaning of an existing result. Add fields instead, to the output schema and to the README
  example. The unit tests compare both with what the tool answers.

## Refreshing the demo

`docs/demo.svg` is rendered from `docs/demo/session.json`, which comes from a real Claude Code session. Put the
`mcpServers` JSON from the README in a file, then capture a session with
`claude -p "<prompt>" --model sonnet --setting-sources "" --append-system-prompt "Answer in English, in at most six short lines." --mcp-config <that file> --strict-mcp-config --allowedTools "mcp__ikea-mcp" --output-format stream-json --verbose > capture.jsonl`.
Run `node scripts/render-demo.mjs --extract capture.jsonl --prompt "<prompt>"`, then `node scripts/render-demo.mjs`, and
commit both files, not the capture. `node scripts/render-demo.mjs --check` fails when the SVG is stale, and the unit
tests run it. The server version in `session.json` comes from `package.json`, so capture with that published version.

## Releasing

1. In a pull request, set the version in `package.json`, `package-lock.json` and in both places in `server.json`, and
   give the `Unreleased` section of `CHANGELOG.md` its number. A unit test fails when `server.json` has another version.
   Compare the section with the last version on npm, installed from npm. Such an install can bring in a newer MCP SDK
   than the `package-lock.json` of that version.
2. After the merge, run `npm publish` in a clone. From a worktree, npm publishes without the commit. Then make a GitHub
   release with the tag `v<version>`. A workflow then attaches `ikea-mcp.mcpb` to it, the bundle for Claude Desktop.
3. Run `mcp-publisher login github` and `mcp-publisher publish`. They put `server.json` in the
   [MCP Registry](https://modelcontextprotocol.io/registry/quickstart), where clients look for servers. The registry
   accepts a version only when npm has it with the same `mcpName`.

## Pull requests

Keep one goal per pull request, say what you ran, and paste the smoke output for anything that touches the live
API. If the change is visible to users, update the README in the same pull request.
