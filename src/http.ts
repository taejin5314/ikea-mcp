import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, IncomingMessage, ServerResponse } from "node:http";
import { isIPv6, type AddressInfo } from "node:net";
import { originValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, localhostAllowedOrigins } from "@modelcontextprotocol/server";
import { createServer } from "./server.js";

const PORT = Number(process.env.PORT ?? 3000);
const LISTEN_HOST = process.env.LISTEN_HOST || undefined; // undefined listens on every address of the machine
const BODY_LIMIT = 1024 * 1024; // 1 MB
const API_KEY = process.env.API_KEY ?? "";
const ALLOWED_ORIGIN_HOSTNAMES = (process.env.ALLOWED_ORIGIN_HOSTNAMES ?? "").split(",").map((host) => host.trim()).filter(Boolean);

// A URL, a port or a wildcard would never match, and nothing would say why.
const notAHostname = ALLOWED_ORIGIN_HOSTNAMES.find((entry) => !/^([\w-]+(\.[\w-]+)*|\[[\da-f:.]+\])$/i.test(entry));
if (notAHostname) throw new Error(`ALLOWED_ORIGIN_HOSTNAMES takes host names such as app.example.com, not ${JSON.stringify(notAHostname)}`);

// The message can quote the client's request. Escape it, so that a line break in it cannot start a new log line.
function logMcpError(err: Error) {
  console.error("ERROR POST /mcp:", JSON.stringify(err.message));
}

// One stateless endpoint for both protocol eras: clients that open with `initialize` and 2026-07-28 clients.
const handleMcp = toNodeHandler(createMcpHandler(createServer, { onerror: logMcpError }), { onerror: logMcpError });

// Any web page can make its visitor's browser call a server on that machine or network (DNS rebinding). The browser then
// names the page's host in Origin. Programs send no Origin, and pass. Answers 403 itself when it returns false.
const passesOriginCheck = originValidation([...localhostAllowedOrigins(), ...ALLOWED_ORIGIN_HOSTNAMES]);

/** Tells the browser that a page that passed the check may read the answer. Ends the browser's preflight request itself, and is then true. */
function answersPreflight(req: IncomingMessage, res: ServerResponse): boolean {
  const { origin } = req.headers;
  if (!origin) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  if (req.method !== "OPTIONS") return false;
  res.setHeader("Access-Control-Allow-Methods", "POST");
  res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] ?? "");
  res.writeHead(204).end();
  return true;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** Some clients can send the key only as `Authorization: Bearer`. The digests make a wrong key take as long to compare as a right one. */
function hasKey({ headers }: IncomingMessage): boolean {
  const keys = [headers["x-api-key"], headers.authorization?.match(/^Bearer +(.+)$/i)?.[1]];
  return keys.some((key) => typeof key === "string" && timingSafeEqual(sha256(key), sha256(API_KEY)));
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      raw += chunk.toString();
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : undefined);
      } catch {
        reject(new Error("invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" }).end(payload);
}

const httpServer = createHttpServer(async (req: IncomingMessage, res: ServerResponse) => {
  const method = req.method ?? "";
  const url = req.url ?? "";
  console.error(`${new Date().toISOString()} ${method} ${url}`);

  try {
    if (url === "/health") {
      sendJson(res, 200, { status: "ok" });
      return;
    }

    if (url !== "/mcp") {
      res.writeHead(404).end("Not found");
      return;
    }

    // Before the key: a preflight request never carries one.
    if (!passesOriginCheck(req, res) || answersPreflight(req, res)) return;

    if (API_KEY && !hasKey(req)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      sendJson(res, 401, { error: "unauthorized", message: "Send the key of this server in the x-api-key header, or as Authorization: Bearer <key>." });
      return;
    }

    await handleMcp(req, res, method === "POST" ? await readBody(req) : undefined);
  } catch (err) {
    const message = err instanceof Error ? err.message : "internal error";
    console.error(`ERROR ${method} ${url}:`, message);
    if (!res.headersSent) {
      sendJson(res, 500, { error: message });
    }
  }
});

httpServer.listen(PORT, LISTEN_HOST, () => {
  const { port } = httpServer.address() as AddressInfo; // PORT=0 takes a free port
  const host = LISTEN_HOST ?? "localhost";
  const address = `http://${isIPv6(host) ? `[${host}]` : host}:${port}`;
  console.error(`ikea-mcp HTTP listening on ${address}/mcp`);
  console.error(`health: ${address}/health`);
  console.error(`auth: ${API_KEY ? "API_KEY required (x-api-key or Authorization: Bearer header)" : "open (set API_KEY to enable)"}`);
});
