import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSemanticMatch,
  detectArbitragePairs,
  extractNumericSignatures,
} from "../src/analytics.mjs";
import { handleMcpRequest } from "../src/mcp-server.mjs";

test("extractNumericSignatures separates years and thresholds", () => {
  const sig = extractNumericSignatures("Will Bitcoin hit $100,000 or 0.35% CPI in 2026?");
  assert.equal(sig.years.has("2026"), true);
  assert.equal(sig.thresholds.has("100000"), true);
  assert.equal(sig.thresholds.has("0.35%"), true);
});

test("computeSemanticMatch penalizes year and threshold conflicts", () => {
  const same = computeSemanticMatch(
    "Will Bitcoin exceed $100k in 2026?",
    "Bitcoin price above $100k by end of 2026"
  );
  const diffThresh = computeSemanticMatch(
    "Will Bitcoin exceed $100k in 2026?",
    "Bitcoin price above $250k by end of 2026"
  );
  const diffYear = computeSemanticMatch(
    "Will Bitcoin exceed $100k in 2026?",
    "Bitcoin price above $100k by end of 2028"
  );

  assert.equal(same.conflictFlags.length, 0);
  assert.ok(diffThresh.conflictFlags.includes("threshold_mismatch"));
  assert.ok(diffYear.conflictFlags.includes("year_mismatch"));
  assert.ok(same.score > diffThresh.score);
  assert.ok(same.score > diffYear.score);
});

test("detectArbitragePairs classifies real-money executable arbs vs play-money signals", () => {
  const markets = [
    {
      platform: "polymarket",
      question: "Will US CPI YoY exceed 3.0% in December 2026?",
      yesProb: 0.40,
      noProb: 0.60,
      liquidityUsd: 25000,
      url: "https://polymarket.com/event/cpi-dec-2026",
    },
    {
      platform: "kalshi",
      question: "US CPI YoY above 3.0% in December 2026",
      yesProb: 0.56,
      noProb: 0.44,
      liquidityUsd: 18000,
      url: "https://kalshi.com/markets/cpi-dec-2026",
    },
    {
      platform: "manifold",
      question: "US CPI YoY above 3.0% in December 2026",
      yesProb: 0.72,
      noProb: 0.28,
      liquidityUsd: 500,
      url: "https://manifold.markets/cpi-dec-2026",
    },
  ];

  const pairs = detectArbitragePairs(markets, { minSpreadPct: 5, minMatchScore: 0.35 });
  assert.ok(pairs.length >= 2);
  // First pair must be EXECUTABLE_ARB (Polymarket + Kalshi)
  assert.equal(pairs[0].classification, "EXECUTABLE_ARB");
  assert.equal(pairs[0].bothRealMoney, true);
  assert.equal(pairs[0].grossArbEdgePct, 16);
  assert.equal(pairs[0].estimatedFeePct, 2.5);
  assert.equal(pairs[0].netArbEdgePct, 13.5);
  assert.ok(pairs[0].recommendedKellyPct > 0 && pairs[0].recommendedKellyPct <= 10);

  // Manifold pairs must be SIGNAL_DIVERGENCE
  const manifoldPair = pairs.find((p) => p.buyYesPlatform === "manifold" || p.buyNoPlatform === "manifold");
  assert.ok(manifoldPair);
  assert.equal(manifoldPair.classification, "SIGNAL_DIVERGENCE");
});

test("MCP server handles initialize, tools/list, and unknown tool", async () => {
  const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" });
  assert.equal(init.result.protocolVersion, "2024-11-05");
  assert.equal(init.result.serverInfo.name, "prediction-market-arb-radar");

  const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  assert.equal(list.result.tools.length, 4);
  const names = list.result.tools.map((t) => t.name);
  assert.ok(names.includes("detect_cross_platform_arbitrage"));
  assert.ok(names.includes("analyze_topic_spread"));

  const bad = await handleMcpRequest({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "nonexistent_tool", arguments: {} },
  });
  assert.equal(bad.error.code, -32601);
});
