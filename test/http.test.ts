import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { networkInterfaces } from "node:os";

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

function post(server: string, body: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${server}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  });
}

/** Calls a tool that needs no answer from IKEA. */
function callListStores(server: string, headers: Record<string, string> = {}): Promise<Response> {
  const params = { name: "list_stores", arguments: { countryCode: "CZ" } };
  return post(server, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }), headers);
}

let open: string;
let restricted: string;

before(async () => {
  [open, restricted] = await Promise.all([
    startServer(),
    startServer({ API_KEY: "secret", ALLOWED_ORIGIN_HOSTNAMES: "App.example, other.example" }),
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

/** What a browser asks before it lets a page on another origin call the server. It never carries the key. */
function preflight(server: string, origin: string): Promise<Response> {
  return fetch(`${server}/mcp`, {
    method: "OPTIONS",
    headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,mcp-protocol-version,x-api-key" },
  });
}

test("a browser lets the pages that pass the check call the server from another origin", async () => {
  for (const [server, origin] of [[restricted, "https://app.example"], [open, "http://localhost:6274"]]) {
    const asked = await preflight(server, origin);
    assert.equal(asked.status, 204, origin);
    assert.equal(asked.headers.get("access-control-allow-origin"), origin);
    assert.equal(asked.headers.get("access-control-allow-methods"), "POST");
    assert.equal(asked.headers.get("access-control-allow-headers"), "content-type,mcp-protocol-version,x-api-key");
  }
  for (const key of ["secret", "wrong"]) {
    const res = await callListStores(restricted, { Origin: "https://app.example", "x-api-key": key });
    assert.equal(res.status, key === "secret" ? 200 : 401);
    assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example", "the page can read the answer, a refusal included");
    assert.equal(res.headers.get("vary"), "Origin");
  }
});

test("a browser does not let another site's page call the server", async () => {
  for (const res of [await preflight(open, "https://evil.example"), await callListStores(open, { Origin: "https://evil.example" })]) {
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  }
});

test("an entry of ALLOWED_ORIGIN_HOSTNAMES that is not a host name ends the start and says so", async () => {
  await Promise.all(["https://app.example", "app.example:8080", "app.example/path", "::1", "*.example"].map((entry) =>
    assert.rejects(startServer({ ALLOWED_ORIGIN_HOSTNAMES: `other.example,[::1],${entry}` }), (err: Error) =>
      err.message.includes(`ALLOWED_ORIGIN_HOSTNAMES takes host names such as app.example.com, not ${JSON.stringify(entry)}`), entry)
  ));
});

test("with API_KEY set, /mcp needs the key and /health does not", async () => {
  const wrong = [{}, { "x-api-key": "wrong" }, { Authorization: "Bearer wrong" }, { Authorization: "Basic secret" }] as Record<string, string>[];
  for (const headers of wrong) {
    const res = await callListStores(restricted, headers);
    assert.deepEqual([res.status, res.headers.get("www-authenticate")], [401, "Bearer"], JSON.stringify(headers));
  }
  for (const headers of [{ "x-api-key": "secret" }, { Authorization: "Bearer secret" }] as Record<string, string>[]) {
    assert.equal((await callListStores(restricted, headers)).status, 200, JSON.stringify(headers));
  }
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

test("a body that is not JSON answers 400 with the JSON-RPC code for a parse error", async () => {
  const res = await post(open, "{");
  assert.deepEqual([res.status, (await res.json()).error?.code], [400, -32700]);
});

test("a body over 1 MB answers 413", async () => {
  const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
  assert.equal((await post(open, ping.padEnd(1024 * 1024))).status, 200);
  // Announces the length and sends nothing: a client that is still sending when the server closes the connection can miss the answer.
  const headers = { "Content-Type": "application/json", "Content-Length": 1024 * 1024 + 1 };
  const tooLong = request(`${open}/mcp`, { method: "POST", headers, signal: AbortSignal.timeout(5000) });
  tooLong.flushHeaders();
  const [res] = await once(tooLong, "response");
  tooLong.destroy();
  assert.equal(res.statusCode, 413);
});

test("a letter that is cut between two chunks of a body arrives whole", async () => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: "Bücherregal", method: "ping" }));
  const insideTheUmlaut = body.indexOf("ü") + 1;
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  const inTwoChunks = request(`${open}/mcp`, { method: "POST", headers });
  inTwoChunks.write(body.subarray(0, insideTheUmlaut));
  inTwoChunks.end(body.subarray(insideTheUmlaut));
  const [res] = await once(inTwoChunks, "response");
  assert.match((await res.setEncoding("utf8").toArray()).join(""), /"id":"Bücherregal"/);
});

test("LISTEN_HOST keeps the server to one address", async () => {
  const local = await startServer({ LISTEN_HOST: "127.0.0.1" });
  assert.equal((await fetch(`${local}/health`)).status, 200);
  await assert.rejects(fetch(`${local.replace("127.0.0.1", "[::1]")}/health`));
});

const hasIPv6 = Object.values(networkInterfaces()).flat().some((address) => address?.family === "IPv6");

test("the log gives an address that works when LISTEN_HOST is an IPv6 address", { skip: !hasIPv6 && "this machine has no IPv6" }, async () => {
  const local = await startServer({ LISTEN_HOST: "::1" });
  assert.equal((await fetch(`${local}/health`)).status, 200);
});
