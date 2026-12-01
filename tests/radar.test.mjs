import test from "node:test";
import assert from "node:assert/strict";
import {
  tokenizeQuestion,
  jaccardSimilarity,
  detectArbitragePairs,
  fetchPolymarket,
  fetchKalshi,
  fetchManifold,
  fetchDelphi,
} from "../src/fetchers.mjs";

test("detectArbitragePairs flags cross-platform probability divergence accurately", () => {
  const sample = [
    {
      platform: "polymarket",
      question: "Will Bitcoin reach $150,000 before 2027?",
      yesProb: 0.42,
      noProb: 0.58,
      url: "https://polymarket.com/event/btc-150k",
    },
    {
      platform: "kalshi",
      question: "Bitcoin reach $150,000 before 2027",
      yesProb: 0.54,
      noProb: 0.46,
      url: "https://kalshi.com/markets/BTC150K",
    },
    {
      platform: "polymarket",
      question: "Will Ethereum flip Bitcoin market cap in 2030?",
      yesProb: 0.90,
      noProb: 0.10,
      url: "https://polymarket.com/event/eth-flip",
    },
  ];

  const pairs = detectArbitragePairs(sample, { minSpreadPct: 5, minMatchScore: 0.4 });
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].buyYesPlatform, "polymarket");
  assert.equal(pairs[0].buyNoPlatform, "kalshi");
  assert.equal(pairs[0].spreadPct, 12);
  assert.equal(pairs[0].grossArbEdgePct, 12);
  assert.equal(pairs[0].combinedYesNoCost, 0.88);
});

test("tokenizeQuestion and jaccardSimilarity ignore stopwords", () => {
  const a = tokenizeQuestion("Will the Fed cut rates in December 2026?");
  const b = tokenizeQuestion("Fed cut rates December 2026");
  assert.equal(jaccardSimilarity(a, b), 1);
});

test("live smoke fetch across Polymarket, Kalshi, Manifold, and Delphi returns normalized markets", async () => {
  const [poly, kalshi, manifold, delphi] = await Promise.all([
    fetchPolymarket(5),
    fetchKalshi(5),
    fetchManifold(5),
    fetchDelphi(5),
  ]);

  assert.ok(poly.length > 0, "Polymarket should return active markets");
  assert.ok(kalshi.length > 0, "Kalshi should return active markets");
  assert.ok(manifold.length > 0, "Manifold should return active binary markets");
  assert.ok(delphi.length > 0, "Delphi should return active markets");

  for (const m of [...poly, ...kalshi, ...manifold, ...delphi]) {
    assert.equal(m.recordType, "market");
    assert.ok(m.question.length > 0);
    assert.ok(m.yesProb >= 0 && m.yesProb <= 1);
    assert.ok(m.noProb >= 0 && m.noProb <= 1);
  }
});
