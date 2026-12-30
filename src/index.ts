#!/usr/bin/env node
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.js";

// The client's first message picks the protocol era: `initialize` for older clients, 2026-07-28 for newer ones.
serveStdio(createServer);
