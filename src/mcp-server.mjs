#!/usr/bin/env node
/**
 * Model Context Protocol (MCP) stdio server for Prediction Market Odds & Arbitrage Radar.
 * Zero external dependencies — implements JSON-RPC 2.0 MCP 2024-11-05 over stdin/stdout.
 *
 * Tools exposed:
 *  - scan_prediction_markets
 *  - detect_cross_platform_arbitrage
 *  - analyze_topic_spread
 *  - get_platform_health
 */

import readline from "node:readline";
import { scanAllPlatforms, PLATFORM_META } from "./fetchers.mjs";

const SERVER_INFO = {
  name: "prediction-market-arb-radar",
  version: "2.0.0",
};

const TOOLS = [
  {
    name: "scan_prediction_markets",
    description:
      "Fetch live active prediction market odds across Polymarket, Kalshi, Manifold, and Delphi with optional keyword and liquidity filters.",
    inputSchema: {
      type: "object",
      properties: {
        platforms: {
          type: "array",
          items: { type: "string", enum: ["polymarket", "kalshi", "manifold", "delphi"] },
          description: "Platforms to query (defaults to all 4).",
        },
        query: { type: "string", description: "Optional case-insensitive keyword filter." },
        limitPerPlatform: { type: "integer", minimum: 1, maximum: 200, default: 30 },
        minLiquidity: { type: "number", minimum: 0, default: 0 },
      },
    },
  },
  {
    name: "detect_cross_platform_arbitrage",
    description:
      "Scan Polymarket, Kalshi, Manifold, and Delphi to detect cross-venue probability spreads, fee-adjusted net arbitrage edge, risk flags, and fractional Kelly sizing.",
    inputSchema: {
      type: "object",
      properties: {
        platforms: {
          type: "array",
          items: { type: "string", enum: ["polymarket", "kalshi", "manifold", "delphi"] },
        },
        query: { type: "string", description: "Optional keyword filter." },
        limitPerPlatform: { type: "integer", minimum: 10, maximum: 200, default: 60 },
        minSpreadPct: { type: "number", minimum: 1, maximum: 95, default: 5 },
        minMatchScore: { type: "number", minimum: 0.15, maximum: 1.0, default: 0.32 },
        excludeConflicts: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "analyze_topic_spread",
    description:
      "Deep-dive quantitative comparison of all live markets matching a specific topic/keyword (e.g. 'Bitcoin', 'Fed', 'CPI', 'Election') across all 4 prediction venues.",
    inputSchema: {
      type: "object",
      required: ["topic"],
      properties: {
        topic: { type: "string", description: "Topic or entity keyword to analyze across venues." },
        limitPerPlatform: { type: "integer", minimum: 20, maximum: 200, default: 80 },
      },
    },
  },
  {
    name: "get_platform_health",
    description:
      "Probe live latency, availability, and fee/currency metadata for Polymarket, Kalshi, Manifold, and Delphi.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

export async function handleMcpRequest(req) {
  const { id, method, params = {} } = req;

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (method === "notifications/initialized" || method === "ping") {
    if (id === undefined) return null;
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: TOOLS },
    };
  }

  if (method === "tools/call") {
    const toolName = params.name;
    const args = params.arguments ?? {};

    try {
      let payload;
      if (toolName === "scan_prediction_markets") {
        const res = await scanAllPlatforms({
          platforms: args.platforms,
          query: args.query ?? "",
          limitPerPlatform: args.limitPerPlatform ?? 30,
          minLiquidity: args.minLiquidity ?? 0,
          findArbitrage: false,
        });
        payload = {
          generatedAt: res.generatedAt,
          durationMs: res.durationMs,
          totalMarkets: res.totalMarkets,
          platformStats: res.platformStats,
          markets: res.markets.slice(0, 60),
        };
      } else if (toolName === "detect_cross_platform_arbitrage") {
        const res = await scanAllPlatforms({
          platforms: args.platforms,
          query: args.query ?? "",
          limitPerPlatform: args.limitPerPlatform ?? 60,
          findArbitrage: true,
          minSpreadPct: args.minSpreadPct ?? 5,
          minMatchScore: args.minMatchScore ?? 0.32,
          excludeConflicts: Boolean(args.excludeConflicts),
        });
        payload = {
          generatedAt: res.generatedAt,
          durationMs: res.durationMs,
          totalMarketsScanned: res.totalMarkets,
          executableArbCount: res.executableArbCount,
          totalAlerts: res.totalArbitrageAlerts,
          platformStats: res.platformStats,
          opportunities: res.arbitragePairs.slice(0, 25),
        };
      } else if (toolName === "analyze_topic_spread") {
        const topic = String(args.topic ?? "").trim();
        const res = await scanAllPlatforms({
          query: topic,
          limitPerPlatform: args.limitPerPlatform ?? 80,
          findArbitrage: true,
          minSpreadPct: 2,
          minMatchScore: 0.25,
        });
        const probs = res.markets.map((m) => m.yesProb);
        const avgProb = probs.length
          ? Number((probs.reduce((a, b) => a + b, 0) / probs.length).toFixed(4))
          : null;
        payload = {
          topic,
          generatedAt: res.generatedAt,
          matchedMarketsCount: res.totalMarkets,
          consensusYesProb: avgProb,
          platformBreakdown: res.platformStats,
          topMarkets: res.markets.slice(0, 20),
          crossVenuePairs: res.arbitragePairs.slice(0, 15),
        };
      } else if (toolName === "get_platform_health") {
        const res = await scanAllPlatforms({
          limitPerPlatform: 5,
          findArbitrage: false,
        });
        payload = {
          checkedAt: res.generatedAt,
          totalDurationMs: res.durationMs,
          venues: Object.fromEntries(
            Object.entries(res.platformStats).map(([k, v]) => [
              k,
              { ...v, ...(PLATFORM_META[k] ?? {}) },
            ])
          ),
        };
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${toolName}` },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: `Error executing ${toolName}: ${err.message}` }],
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

// Start stdio loop when invoked directly
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/^.*\//, ""));
if (isMain) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleMcpRequest(req);
      if (res) process.stdout.write(`${JSON.stringify(res)}\n`);
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: `Parse error: ${err.message}` },
        })}\n`
      );
    }
  });
}
