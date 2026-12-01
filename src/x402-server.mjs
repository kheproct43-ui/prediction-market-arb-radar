#!/usr/bin/env node
/**
 * Standalone Node.js HTTP server for NEON ArbAgent x402 API.
 * Deployable on Render, Railway, Fly.io, or run locally via `npm run x402`.
 */

import http from "node:http";
import { handleX402Request, getConfig } from "./x402-handler.mjs";

const port = Number(process.env.PORT || 3402);
const cfg = getConfig();

const server = http.createServer(async (req, res) => {
  try {
    const result = await handleX402Request(req);
    res.writeHead(result.status, result.headers);
    res.end(result.body);
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Internal server error", detail: err.message }));
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`NEON ArbAgent x402 API listening on http://0.0.0.0:${port}`);
  console.log(`  payTo (Base USDC): ${cfg.payTo}`);
  console.log(`  facilitator:       ${cfg.facilitatorUrl}`);
});
