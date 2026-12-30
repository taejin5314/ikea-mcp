import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";

const servers: ChildProcess[] = [];

/** Starts the HTTP server on a free port and answers its address. */
async function startServer(env: Record<string, string> = {}): Promise<string> {
  const server = spawn(process.execPath, ["--import", "tsx/esm", "src/http.ts"], {
    env: { ...process.env, API_KEY: "", ALLOWED_ORIGIN_HOSTNAMES: "", ...env, PORT: "0" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  servers.push(server);
  let log = "";
  return new Promise((resolve, reject) => {
    server.stderr!.on("data", (chunk) => {
      log += chunk;
      const address = log.match(/listening on (http:\S+)\/mcp/);
      if (address) resolve(address[1]);
    });
    server.on("exit", (code) => reject(new Error(`the server ended with code ${code}: ${log}`)));
  });
}

/** Calls a tool that needs no answer from IKEA. */
function callListStores(server: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${server}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_stores", arguments: { countryCode: "CZ" } } }),
  });
}

let open: string;
let restricted: string;

before(async () => {
  [open, restricted] = await Promise.all([
    startServer(),
    startServer({ API_KEY: "secret", ALLOWED_ORIGIN_HOSTNAMES: "app.example, other.example" }),
  ]);
});

after(() => servers.forEach((server) => server.kill()));

test("a program that sends no Origin gets an answer, and so does a page on this machine", async () => {
  for (const headers of [{}, { Origin: "http://localhost:6274" }, { Origin: "http://127.0.0.1:8080" }, { Origin: "http://[::1]:8080" }] as Record<string, string>[]) {
    const res = await callListStores(open, headers);
    assert.equal(res.status, 200, JSON.stringify(headers));
    assert.match(await res.text(), /Zlicin/);
  }
});

test("a page on another host is refused with 403", async () => {
  for (const origin of ["http://evil.example", "https://localhost.evil.example", "null"]) {
    const res = await callListStores(open, { Origin: origin });
    assert.equal(res.status, 403, origin);
    assert.match((await res.json()).error.message, /Invalid Origin/);
  }
});

test("ALLOWED_ORIGIN_HOSTNAMES lets the pages of those hosts in, and no others", async () => {
  const key = { "x-api-key": "secret" };
  assert.equal((await callListStores(restricted, { ...key, Origin: "https://app.example" })).status, 200);
  assert.equal((await callListStores(restricted, { ...key, Origin: "https://other.example:8443" })).status, 200);
  assert.equal((await callListStores(restricted, { ...key, Origin: "https://evil.example" })).status, 403);
});

test("with API_KEY set, /mcp needs the key and /health does not", async () => {
  assert.equal((await callListStores(restricted)).status, 401);
  assert.equal((await callListStores(restricted, { "x-api-key": "wrong" })).status, 401);
  assert.equal((await callListStores(restricted, { "x-api-key": "secret" })).status, 200);
  const health = await fetch(`${restricted}/health`);
  assert.deepEqual([health.status, await health.json()], [200, { status: "ok" }]);
});

test("GET and DELETE on /mcp answer 405: there is no stream to open and no session to end", async () => {
  for (const method of ["GET", "DELETE"]) {
    const res = await fetch(`${open}/mcp`, { method, headers: { Accept: "text/event-stream" } });
    assert.equal(res.status, 405, method);
  }
  assert.equal((await fetch(`${open}/other`)).status, 404);
});
