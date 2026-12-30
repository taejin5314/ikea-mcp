import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { listTools } from "../src/server.js";

const servers: ChildProcess[] = [];
after(() => servers.forEach((server) => server.kill()));

function startServer() {
  const server = spawn(process.execPath, ["--import", "tsx/esm", "src/index.ts"], { stdio: ["pipe", "pipe", "inherit"] });
  servers.push(server);
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  const send = (message: object) => server.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
  let id = 0;
  return {
    notify: (method: string) => send({ method }),
    /** The next line the server prints has to be the answer: a line of anything else breaks a stdio client. */
    async ask(method: string, params: object) {
      send({ id: ++id, method, params });
      const { value } = await lines.next();
      const answer = JSON.parse(value);
      assert.equal(answer.id, id, value);
      assert.equal(answer.error, undefined, value);
      return answer.result;
    },
    /** The exit code after the client leaves by closing stdin. */
    close: () =>
      new Promise((resolve) => {
        server.on("exit", resolve);
        server.stdin.end();
      }),
  };
}

const LIST_STORES = { name: "list_stores", arguments: { countryCode: "CZ" } };
const TOOL_NAMES = listTools().map((tool) => tool.name);

test("a client of a 2025 protocol version works over stdio, and the server ends when it leaves", { timeout: 20_000 }, async () => {
  const server = startServer();
  const hello = await server.ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  assert.deepEqual([hello.protocolVersion, hello.serverInfo.name], ["2025-11-25", "ikea-mcp"]);
  server.notify("notifications/initialized");
  assert.deepEqual((await server.ask("tools/list", {})).tools.map((tool: { name: string }) => tool.name), TOOL_NAMES);
  assert.match((await server.ask("tools/call", LIST_STORES)).content[0].text, /Zlicin/);
  assert.equal(await server.close(), 0);
});

test("a 2026-07-28 client works over stdio, and the server ends when it leaves", { timeout: 20_000 }, async () => {
  const server = startServer();
  const _meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "test", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  };
  assert.deepEqual((await server.ask("tools/list", { _meta })).tools.map((tool: { name: string }) => tool.name), TOOL_NAMES);
  assert.match((await server.ask("tools/call", { ...LIST_STORES, _meta })).content[0].text, /Zlicin/);
  assert.equal(await server.close(), 0);
});
