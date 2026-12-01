import test from "node:test";
import assert from "node:assert/strict";
import {
  BASE_USDC_ASSET,
  DEFAULT_PAY_TO,
  handleX402Request,
} from "../src/x402-handler.mjs";

const MOCK_SCAN_RESULT = {
  generatedAt: "2026-12-02T03:15:00.000Z",
  durationMs: 420,
  totalMarkets: 2,
  platformStats: { polymarket: { status: "ok", count: 1 }, kalshi: { status: "ok", count: 1 } },
  totalArbitrageAlerts: 1,
  executableArbCount: 1,
  arbitragePairs: [
    {
      classification: "EXECUTABLE_ARB",
      spreadPct: 3.3,
      netArbEdgePct: 0.8,
      matchScore: 1.0,
    },
  ],
  markets: [
    {
      platform: "polymarket",
      id: "pm-1",
      question: "Will Bitcoin reach $150,000 in 2026?",
      yesProb: 0.42,
      noProb: 0.58,
      volumeUsd: 120000,
      liquidityUsd: 80000,
      url: "https://polymarket.com/event/btc-150k",
    },
    {
      platform: "kalshi",
      id: "kx-1",
      question: "Will Bitcoin reach $150,000 in 2026?",
      yesProb: 0.48,
      noProb: 0.52,
      volumeUsd: 90000,
      liquidityUsd: 60000,
      url: "https://kalshi.com/markets/KXBTC",
    },
  ],
  platformErrors: [],
};

test("x402 health and discovery manifest return 200 with Base USDC metadata", async () => {
  const health = await handleX402Request({
    method: "GET",
    url: "/api/v1/health",
    headers: { host: "arb.example.com", "x-forwarded-proto": "https" },
  });
  assert.equal(health.status, 200);
  const hBody = JSON.parse(health.body);
  assert.equal(hBody.status, "ok");
  assert.equal(hBody.payTo, DEFAULT_PAY_TO);
  assert.equal(hBody.asset, BASE_USDC_ASSET);
  assert.equal(hBody.settlesAfterSuccess, true);

  const manifest = await handleX402Request({
    method: "GET",
    url: "/.well-known/x402",
    headers: { host: "arb.example.com", "x-forwarded-proto": "https" },
  });
  assert.equal(manifest.status, 200);
  const mBody = JSON.parse(manifest.body);
  assert.equal(mBody.x402Version, 2);
  assert.equal(mBody.endpoints.length, 2);
  assert.equal(mBody.endpoints[0].url, "https://arb.example.com/api/v1/arb-radar");
});

test("unpaid request to paid route returns HTTP 402 with both v1 JSON body and v2 PAYMENT-REQUIRED header", async () => {
  const res = await handleX402Request({
    method: "GET",
    url: "/api/v1/arb-radar?minSpread=3",
    headers: { host: "arb.example.com", "x-forwarded-proto": "https" },
  });
  assert.equal(res.status, 402);
  const body = JSON.parse(res.body);
  assert.equal(body.x402Version, 1);
  assert.equal(body.accepts[0].network, "base");
  assert.equal(body.accepts[0].maxAmountRequired, "20000");
  assert.equal(body.accepts[0].asset, BASE_USDC_ASSET);
  assert.equal(body.accepts[0].payTo, DEFAULT_PAY_TO);

  const v2Header = res.headers["PAYMENT-REQUIRED"];
  assert.ok(v2Header, "PAYMENT-REQUIRED header must be present");
  const decodedV2 = JSON.parse(Buffer.from(v2Header, "base64").toString("utf8"));
  assert.equal(decodedV2.x402Version, 2);
  assert.equal(decodedV2.accepts[0].network, "eip155:8453");
  assert.equal(decodedV2.accepts[0].amount, "20000");
});

test("settle-after-success: returns 502 and never settles when upstream scan returns 0 markets", async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ isValid: true }),
    };
  };
  const emptyScan = async () => ({ ...MOCK_SCAN_RESULT, totalMarkets: 0, markets: [] });
  const paymentHeader = Buffer.from(JSON.stringify({ x402Version: 2, payload: { sig: "0xabc" } })).toString("base64");

  const res = await handleX402Request(
    {
      method: "GET",
      url: "/api/v1/topic-spread?q=nonexistent",
      headers: { host: "arb.example.com", "payment-signature": paymentHeader },
    },
    { fetch: mockFetch, scanAllPlatforms: emptyScan }
  );

  assert.equal(res.status, 502);
  assert.equal(calls.length, 1, "only /verify should be called, never /settle");
  assert.ok(calls[0].endsWith("/verify"));
});

test("valid payment verifies, scans, settles, and returns 200 with PAYMENT-RESPONSE header", async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    if (url.endsWith("/verify")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ isValid: true }) };
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, transaction: "0xdeadbeef", network: "eip155:8453" }),
    };
  };
  const paymentHeader = Buffer.from(JSON.stringify({ x402Version: 2, payload: { sig: "0x123" } })).toString("base64");

  const res = await handleX402Request(
    {
      method: "GET",
      url: "/api/v1/topic-spread?q=bitcoin",
      headers: { host: "arb.example.com", "payment-signature": paymentHeader },
    },
    { fetch: mockFetch, scanAllPlatforms: async () => MOCK_SCAN_RESULT }
  );

  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].endsWith("/verify"));
  assert.ok(calls[1].endsWith("/settle"));
  assert.ok(res.headers["PAYMENT-RESPONSE"]);
  const body = JSON.parse(res.body);
  assert.equal(body.query, "bitcoin");
  assert.equal(body.totalMatchedMarkets, 2);
  assert.equal(body.probabilityRange.maxSpreadPct, 6);
});

test("free /api/v1/sample returns shaped live preview data", async () => {
  const res = await handleX402Request(
    {
      method: "GET",
      url: "/api/v1/sample?q=bitcoin",
      headers: { host: "arb.example.com" },
    },
    { scanAllPlatforms: async () => MOCK_SCAN_RESULT }
  );
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.mode, "free_sample");
  assert.equal(body.query, "bitcoin");
  assert.equal(body.sampleMarkets.length, 2);
});
