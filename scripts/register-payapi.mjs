#!/usr/bin/env node
/**
 * Registers a deployed NEON ArbAgent x402 HTTPS server on PayAPI Market
 * via the official MCP endpoint (https://payapi.market/mcp -> submit_listing).
 *
 * Usage:
 *   node scripts/register-payapi.mjs --base-url https://your-app.vercel.app --email you@example.com
 */

import { DEFAULT_PAY_TO } from "../src/x402-handler.mjs";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      args[a.slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const baseUrl = (args["base-url"] || process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");
const email = (args.email || process.env.PAYAPI_CONTACT_EMAIL || "").trim();
const payTo = (args["pay-to"] || process.env.X402_PAY_TO || DEFAULT_PAY_TO).trim();

if (!baseUrl.startsWith("https://")) {
  console.error("Error: --base-url must be a public https:// URL (e.g. https://your-app.vercel.app)");
  process.exit(1);
}
if (!email || !email.includes("@")) {
  console.error("Error: --email is required (e.g. --email you@example.com)");
  process.exit(1);
}

async function submitRoute(route) {
  const payload = {
    jsonrpc: "2.0",
    id: Date.now(),
    method: "tools/call",
    params: {
      name: "submit_listing",
      arguments: {
        url: `${baseUrl}${route.path}`,
        base_url: baseUrl,
        name: route.name,
        description: route.description,
        method: "GET",
        price: route.price,
        networks: ["base"],
        payTo,
        contact_email: email,
        provider_name: "NEON ArbAgent",
        category: "Finance",
        sample_input: route.sample_input,
        sample_url: `${baseUrl}/api/v1/sample?${route.sample_input}`,
        input_param_to_vary: route.vary,
        settles_after_success: true,
      },
    },
  };

  const res = await fetch("https://payapi.market/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": "NEON-ArbAgent-x402/3.0",
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  console.log(`\n=== Submitted ${route.path} [HTTP ${res.status}] ===`);
  console.log(text);
}

const routes = [
  {
    path: "/api/v1/arb-radar",
    name: "NEON ArbAgent - 4-Venue Prediction Market Arbitrage Radar",
    description:
      "Live cross-platform prediction market arbitrage and probability divergence scanner across Polymarket, Kalshi, Manifold, and Delphi with entity-verified matching, net edge after fees, and Quarter-Kelly sizing.",
    price: 0.02,
    sample_input: "minSpread=3&limit=100",
    vary: "q",
  },
  {
    path: "/api/v1/topic-spread",
    name: "NEON ArbAgent - Cross-Venue Topic Odds & Spread API",
    description:
      "Real-time implied probability comparison for any topic across Polymarket, Kalshi, Manifold, and Delphi (e.g. ?q=bitcoin or ?q=fed) with min/max probability spread and arbitrage alerts.",
    price: 0.01,
    sample_input: "q=bitcoin",
    vary: "q",
  },
];

for (const r of routes) {
  await submitRoute(r);
}
