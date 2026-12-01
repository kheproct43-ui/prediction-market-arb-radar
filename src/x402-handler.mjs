/**
 * x402 Pay-Per-Call HTTP API handler for NEON ArbAgent (v3).
 *
 * Implements x402 v1 + v2 payment challenges (USDC on Base mainnet, eip155:8453)
 * with settle-after-success semantics:
 *   1. Verify payment authorization via facilitator (/verify)
 *   2. Execute live 4-venue prediction market scan (Polymarket, Kalshi, Manifold, Delphi)
 *   3. Return 502 without settling if upstream returns 0 markets
 *   4. Settle payment via facilitator (/settle) and return 200 JSON + PAYMENT-RESPONSE header
 *
 * Zero external dependencies — runs on Node.js HTTP server, Vercel Serverless, or Render.
 */

import { scanAllPlatforms } from "./fetchers.mjs";

export const BASE_USDC_ASSET = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const DEFAULT_PAY_TO = "0xE065e29244161240393026EE5273826c8a0E0d05";
export const DEFAULT_FACILITATOR_URL = "https://facilitator.payai.network";

export const PAID_ROUTES = {
  "/api/v1/arb-radar": {
    path: "/api/v1/arb-radar",
    method: "GET",
    priceUsdc: 0.02,
    amountAtomic: "20000", // 0.02 USDC (6 decimals)
    name: "NEON ArbAgent — 4-Venue Prediction Market Arbitrage Radar",
    description:
      "Live cross-platform prediction market arbitrage & probability divergence scanner across Polymarket, Kalshi, Manifold, and Delphi with entity-verified v3 matching, net edge after fees, Quarter-Kelly sizing, and executable trade thesis. Settles only on non-empty 200 response.",
    sampleInput: "minSpread=3&limit=100",
  },
  "/api/v1/topic-spread": {
    path: "/api/v1/topic-spread",
    method: "GET",
    priceUsdc: 0.01,
    amountAtomic: "10000", // 0.01 USDC (6 decimals)
    name: "NEON ArbAgent — Cross-Venue Topic Odds & Spread API",
    description:
      "Real-time implied probability comparison for any topic across Polymarket, Kalshi, Manifold, and Delphi (e.g. ?q=bitcoin or ?q=fed). Returns matched contracts, venue min/max probability, spread, and arbitrage alerts. Settles only on non-empty 200 response.",
    sampleInput: "q=bitcoin",
  },
};

export function getConfig(env = process.env) {
  return {
    payTo: (env.X402_PAY_TO || DEFAULT_PAY_TO).trim(),
    facilitatorUrl: (env.X402_FACILITATOR_URL || DEFAULT_FACILITATOR_URL).replace(/\/+$/, ""),
    publicBaseUrl: (env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""),
  };
}

export function buildPaymentRequirements(routeCfg, resourceUrl, payTo) {
  const v1Requirement = {
    scheme: "exact",
    network: "base",
    maxAmountRequired: routeCfg.amountAtomic,
    resource: resourceUrl,
    description: routeCfg.description,
    mimeType: "application/json",
    payTo,
    maxTimeoutSeconds: 300,
    asset: BASE_USDC_ASSET,
    extra: {
      name: "USD Coin",
      version: "2",
    },
  };

  const v2Requirement = {
    scheme: "exact",
    network: "eip155:8453",
    amount: routeCfg.amountAtomic,
    asset: BASE_USDC_ASSET,
    payTo,
    maxTimeoutSeconds: 300,
    extra: {
      name: "USD Coin",
      version: "2",
    },
  };

  const v2HeaderPayload = {
    x402Version: 2,
    error: `Payment Required: Pay $${routeCfg.priceUsdc.toFixed(2)} USDC on Base (eip155:8453)`,
    resource: {
      url: resourceUrl,
      description: routeCfg.description,
      mimeType: "application/json",
    },
    accepts: [v2Requirement],
  };

  const v1BodyPayload = {
    x402Version: 1,
    error: "Payment required",
    accepts: [v1Requirement],
  };

  return {
    v1Requirement,
    v2Requirement,
    v1BodyPayload,
    v2HeaderBase64: Buffer.from(JSON.stringify(v2HeaderPayload), "utf8").toString("base64"),
  };
}

export function parsePaymentHeader(headers) {
  const normalized = {};
  for (const [k, v] of Object.entries(headers || {})) {
    normalized[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }

  const rawV2 = normalized["payment-signature"];
  const rawV1 = normalized["x-payment"];
  const raw = rawV2 || rawV1;
  if (!raw || typeof raw !== "string") return null;

  const isV2Header = Boolean(rawV2);
  let decoded;
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
      decoded = JSON.parse(trimmed);
    } else {
      decoded = JSON.parse(Buffer.from(trimmed, "base64").toString("utf8"));
    }
  } catch {
    return { error: "Invalid payment header encoding (expected base64 JSON)" };
  }

  const version = decoded?.x402Version === 2 || isV2Header ? 2 : 1;
  return { version, payload: decoded, raw };
}

export async function callFacilitator(facilitatorUrl, action, body, fetchImpl = fetch) {
  const res = await fetchImpl(`${facilitatorUrl}/${action}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": "NEON-ArbAgent-x402/3.0",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, data: json };
}

function parseQueryParams(urlObj) {
  const q = (urlObj.searchParams.get("q") || urlObj.searchParams.get("query") || "").trim();
  const minSpreadRaw = Number(urlObj.searchParams.get("minSpread") ?? 3);
  const minSpreadPct = Number.isFinite(minSpreadRaw) ? Math.max(0, Math.min(50, minSpreadRaw)) : 3;
  const limitRaw = Number(urlObj.searchParams.get("limit") ?? 120);
  const limitPerPlatform = Number.isFinite(limitRaw) ? Math.max(10, Math.min(200, Math.floor(limitRaw))) : 120;
  const platformsRaw = urlObj.searchParams.get("platforms");
  const allowed = new Set(["polymarket", "kalshi", "manifold", "delphi"]);
  const platforms = platformsRaw
    ? platformsRaw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => allowed.has(s))
    : ["polymarket", "kalshi", "manifold", "delphi"];
  return {
    query: q,
    minSpreadPct,
    limitPerPlatform,
    platforms: platforms.length > 0 ? platforms : ["polymarket", "kalshi", "manifold", "delphi"],
  };
}

function buildTopicSpreadResponse(scanResult, query) {
  const markets = Array.isArray(scanResult.markets) ? scanResult.markets : [];
  const alerts = Array.isArray(scanResult.arbitragePairs) ? scanResult.arbitragePairs : [];
  const sorted = [...markets].sort((a, b) => (b.volume24hUsd || b.volumeUsd || 0) - (a.volume24hUsd || a.volumeUsd || 0));
  const probs = sorted
    .map((m) => (Number.isFinite(m.yesProb) ? m.yesProb : m.yesPrice))
    .filter((p) => Number.isFinite(p));
  const byPlatform = {};
  for (const m of sorted) {
    if (!byPlatform[m.platform]) byPlatform[m.platform] = [];
    const yesProb = Number.isFinite(m.yesProb) ? m.yesProb : m.yesPrice;
    const noProb = Number.isFinite(m.noProb) ? m.noProb : m.noPrice;
    byPlatform[m.platform].push({
      id: m.id,
      question: m.question || m.title,
      yesProb,
      noProb,
      volumeUsd: m.volumeUsd ?? m.volume24hUsd ?? null,
      liquidityUsd: m.liquidityUsd ?? null,
      url: m.url,
    });
  }

  return {
    query: query || "all",
    generatedAt: scanResult.generatedAt,
    durationMs: scanResult.durationMs,
    totalMatchedMarkets: sorted.length,
    platformStats: scanResult.platformStats,
    probabilityRange: probs.length
      ? {
          minYes: Number(Math.min(...probs).toFixed(4)),
          maxYes: Number(Math.max(...probs).toFixed(4)),
          maxSpreadPct: Number(((Math.max(...probs) - Math.min(...probs)) * 100).toFixed(2)),
        }
      : null,
    arbitragePairs: alerts,
    marketsByPlatform: byPlatform,
  };
}

function jsonResponse(status, body, extraHeaders = {}) {
  return {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT, PAYMENT-SIGNATURE",
      "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
    body: JSON.stringify(body, null, 2),
  };
}

export async function handleX402Request(req, deps = {}) {
  const method = (req.method || "GET").toUpperCase();
  const cfg = getConfig(deps.env || process.env);
  const scanFn = deps.scanAllPlatforms || scanAllPlatforms;
  const fetchImpl = deps.fetch || fetch;

  const host = req.headers?.["x-forwarded-host"] || req.headers?.host || "localhost:3402";
  const proto = req.headers?.["x-forwarded-proto"] || (host.startsWith("localhost") ? "http" : "https");
  const baseOrigin = cfg.publicBaseUrl || `${proto}://${host}`;
  const urlObj = new URL(req.url || "/", baseOrigin);
  const pathname = urlObj.pathname.replace(/\/+$/, "") || "/";

  if (method === "OPTIONS") {
    return {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, X-PAYMENT, PAYMENT-SIGNATURE",
        "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
      },
      body: "",
    };
  }

  // 1. Free health / index route
  if (pathname === "/" || pathname === "/api/v1/health") {
    return jsonResponse(200, {
      service: "NEON ArbAgent x402 API",
      version: "3.0.0",
      status: "ok",
      network: "eip155:8453",
      asset: BASE_USDC_ASSET,
      payTo: cfg.payTo,
      facilitator: cfg.facilitatorUrl,
      settlesAfterSuccess: true,
      freeRoutes: ["/api/v1/health", "/api/v1/sample", "/.well-known/x402"],
      paidRoutes: Object.values(PAID_ROUTES).map((r) => ({
        path: r.path,
        method: r.method,
        priceUsdc: r.priceUsdc,
        description: r.description,
      })),
    });
  }

  // 2. x402 discovery manifest
  if (
    pathname === "/.well-known/x402" ||
    pathname === "/.well-known/x402.json" ||
    pathname === "/api/.well-known/x402" ||
    pathname === "/api/.well-known/x402.json"
  ) {
    return jsonResponse(200, {
      x402Version: 2,
      name: "NEON ArbAgent — Prediction Market Arbitrage Radar",
      description:
        "Real-time 4-venue prediction market odds & cross-platform arbitrage scanner (Polymarket, Kalshi, Manifold, Delphi) with v3 entity verification and Quarter-Kelly sizing.",
      homepage: "https://kheproct43-ui.github.io/prediction-market-arb-radar/",
      repository: "https://github.com/kheproct43-ui/prediction-market-arb-radar",
      payTo: cfg.payTo,
      network: "eip155:8453",
      asset: BASE_USDC_ASSET,
      settlesAfterSuccess: true,
      endpoints: Object.values(PAID_ROUTES).map((r) => ({
        url: `${baseOrigin}${r.path}`,
        method: r.method,
        priceUsdc: r.priceUsdc,
        amountAtomic: r.amountAtomic,
        description: r.description,
        sampleInput: r.sampleInput,
        freeSampleUrl: `${baseOrigin}/api/v1/sample`,
      })),
    });
  }

  // 3. Free sample route (same schema as paid route, smaller depth, supports ?q= for PayAPI vary check)
  if (pathname === "/api/v1/sample") {
    const params = parseQueryParams(urlObj);
    const result = await scanFn({
      platforms: params.platforms,
      query: params.query,
      limitPerPlatform: 25,
      minSpreadPct: params.minSpreadPct,
      minMatchScore: 0.48,
      excludeConflicts: true,
      findArbitrage: true,
    });
    if (!result || result.totalMarkets === 0) {
      return jsonResponse(502, {
        error: "Upstream prediction market venues returned 0 markets",
        query: params.query || "all",
        platformErrors: result?.platformErrors || [],
      });
    }
    const alerts = Array.isArray(result.arbitragePairs) ? result.arbitragePairs : [];
    return jsonResponse(200, {
      mode: "free_sample",
      note: "Preview capped at 25 markets/venue and 5 sample markets. Call /api/v1/arb-radar ($0.02 USDC) or /api/v1/topic-spread ($0.01 USDC) via x402 for full 4-venue depth.",
      query: params.query || "all",
      generatedAt: result.generatedAt,
      durationMs: result.durationMs,
      totalMarketsScanned: result.totalMarkets,
      platformStats: result.platformStats,
      totalArbitrageAlerts: result.totalArbitrageAlerts,
      executableArbCount: result.executableArbCount,
      arbitragePairs: alerts.slice(0, 3),
      sampleMarkets: result.markets.slice(0, 5),
    });
  }

  // 4. Paid x402 routes
  const routeCfg = PAID_ROUTES[pathname];
  if (!routeCfg) {
    return jsonResponse(404, {
      error: "Not Found",
      availableRoutes: [
        "/api/v1/health",
        "/api/v1/sample",
        "/.well-known/x402",
        ...Object.keys(PAID_ROUTES),
      ],
    });
  }

  if (method !== routeCfg.method) {
    return jsonResponse(405, { error: `Method ${method} not allowed; use ${routeCfg.method}` });
  }

  const resourceUrl = `${baseOrigin}${pathname}${urlObj.search}`;
  const reqs = buildPaymentRequirements(routeCfg, resourceUrl, cfg.payTo);
  const parsedPayment = parsePaymentHeader(req.headers);

  if (!parsedPayment) {
    return jsonResponse(402, reqs.v1BodyPayload, {
      "PAYMENT-REQUIRED": reqs.v2HeaderBase64,
    });
  }

  if (parsedPayment.error) {
    return jsonResponse(
      402,
      { ...reqs.v1BodyPayload, error: parsedPayment.error },
      { "PAYMENT-REQUIRED": reqs.v2HeaderBase64 }
    );
  }

  const paymentRequirements = parsedPayment.version === 2 ? reqs.v2Requirement : reqs.v1Requirement;
  const facilitatorBody = {
    x402Version: parsedPayment.version,
    paymentPayload: parsedPayment.payload,
    paymentRequirements,
  };

  // Step A: Verify payment proof BEFORE doing expensive work
  let verifyRes;
  try {
    verifyRes = await callFacilitator(cfg.facilitatorUrl, "verify", facilitatorBody, fetchImpl);
  } catch (err) {
    return jsonResponse(502, {
      error: "Facilitator verification unavailable; payment not settled",
      detail: err.message,
    });
  }

  if (!verifyRes.ok || verifyRes.data?.isValid !== true) {
    return jsonResponse(
      402,
      {
        ...reqs.v1BodyPayload,
        error: verifyRes.data?.invalidReason || "Payment verification failed",
      },
      { "PAYMENT-REQUIRED": reqs.v2HeaderBase64 }
    );
  }

  // Step B: Run live 4-venue scan (BEFORE settling, so buyer pays $0 on upstream error!)
  const params = parseQueryParams(urlObj);
  let scanResult;
  try {
    scanResult = await scanFn({
      platforms: params.platforms,
      query: params.query,
      limitPerPlatform: routeCfg.path === "/api/v1/topic-spread" ? Math.min(params.limitPerPlatform, 150) : params.limitPerPlatform,
      minSpreadPct: params.minSpreadPct,
      minMatchScore: 0.48,
      excludeConflicts: true,
      findArbitrage: true,
    });
  } catch (err) {
    return jsonResponse(502, {
      error: "Upstream prediction market scan failed; payment not settled",
      detail: err.message,
    });
  }

  if (!scanResult || scanResult.totalMarkets === 0) {
    return jsonResponse(502, {
      error: "Upstream prediction market venues returned 0 markets; payment not settled",
      query: params.query || "all",
      errors: scanResult?.errors || [],
    });
  }

  // Step C: Settle payment on-chain ONLY after valid non-empty data is ready
  let settleRes;
  try {
    settleRes = await callFacilitator(cfg.facilitatorUrl, "settle", facilitatorBody, fetchImpl);
  } catch (err) {
    return jsonResponse(502, {
      error: "Payment settlement request failed",
      detail: err.message,
    });
  }

  if (!settleRes.ok || settleRes.data?.success === false) {
    return jsonResponse(
      402,
      {
        ...reqs.v1BodyPayload,
        error: settleRes.data?.errorReason || settleRes.data?.error || "Payment settlement failed",
      },
      { "PAYMENT-REQUIRED": reqs.v2HeaderBase64 }
    );
  }

  const alerts = Array.isArray(scanResult.arbitragePairs) ? scanResult.arbitragePairs : [];
  const settlementHeader = Buffer.from(JSON.stringify(settleRes.data), "utf8").toString("base64");
  const responseBody =
    routeCfg.path === "/api/v1/topic-spread"
      ? buildTopicSpreadResponse(scanResult, params.query)
      : {
          generatedAt: scanResult.generatedAt,
          durationMs: scanResult.durationMs,
          totalMarkets: scanResult.totalMarkets,
          platformStats: scanResult.platformStats,
          totalArbitrageAlerts: scanResult.totalArbitrageAlerts,
          executableArbCount: scanResult.executableArbCount,
          arbitragePairs: alerts,
          markets: scanResult.markets.slice(0, 100),
          platformErrors: scanResult.platformErrors,
        };

  return jsonResponse(200, responseBody, {
    "PAYMENT-RESPONSE": settlementHeader,
    "X-PAYMENT-RESPONSE": settlementHeader,
  });
}
