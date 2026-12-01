const STOPWORDS = new Set([
  "will", "the", "a", "an", "in", "on", "of", "to", "for", "by", "at", "be",
  "is", "are", "was", "were", "or", "and", "from", "with", "that", "this",
  "before", "after", "during", "per", "official", "results", "win", "above",
  "below", "more", "than", "least", "yes", "no", "between", "into", "over",
  "have", "has", "had", "does", "did", "can", "could", "would", "should",
  "market", "price", "end", "next", "new", "any", "all", "its", "their"
]);

// Approximate effective taker/settlement fee in percentage points (conservative)
export const PLATFORM_META = {
  polymarket: { realMoney: true, feePct: 1.0, currency: "USDC", label: "Polymarket" },
  kalshi: { realMoney: true, feePct: 1.5, currency: "USD", label: "Kalshi" },
  delphi: { realMoney: true, feePct: 1.0, currency: "USDC", label: "Delphi" },
  manifold: { realMoney: false, feePct: 0.0, currency: "MANA (play)", label: "Manifold" },
};

export function tokenizeQuestion(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
  );
}

/**
 * Extract normalized numeric thresholds and years from a market question
 * so we avoid matching "$100k" with "$150k" or "2026" with "2028".
 */
export function extractNumericSignatures(text) {
  const s = String(text || "").toLowerCase();
  const years = new Set();
  const thresholds = new Set();

  for (const m of s.matchAll(/\b(20[2-3][0-9])\b/g)) {
    years.add(m[1]);
  }
  for (const m of s.matchAll(/(\$?\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|k|m|b|bps)?(?![a-z0-9])/g)) {
    const rawNum = m[1].replace(/[$,]/g, "");
    const unit = m[2] || "";
    if (/^20[2-3][0-9]$/.test(rawNum) && !unit) continue;
    thresholds.add(`${rawNum}${unit}`);
  }
  return { years, thresholds };
}

export function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Semantic similarity score combining token Jaccard + numeric/year consistency check.
 * Returns { score, sharedTokens, conflictFlags }.
 */
export function computeSemanticMatch(qA, qB, tokensA = tokenizeQuestion(qA), tokensB = tokenizeQuestion(qB)) {
  const baseSim = jaccardSimilarity(tokensA, tokensB);
  const sharedTokens = [];
  for (const t of tokensA) {
    if (tokensB.has(t)) sharedTokens.push(t);
  }

  const numA = extractNumericSignatures(qA);
  const numB = extractNumericSignatures(qB);
  const conflictFlags = [];
  let penalty = 1.0;

  if (numA.years.size > 0 && numB.years.size > 0) {
    let yearOverlap = false;
    for (const y of numA.years) {
      if (numB.years.has(y)) yearOverlap = true;
    }
    if (!yearOverlap) {
      conflictFlags.push("year_mismatch");
      penalty *= 0.45;
    }
  }

  if (numA.thresholds.size > 0 && numB.thresholds.size > 0) {
    let threshOverlap = false;
    for (const th of numA.thresholds) {
      if (numB.thresholds.has(th)) threshOverlap = true;
    }
    if (!threshOverlap) {
      conflictFlags.push("threshold_mismatch");
      penalty *= 0.5;
    }
  }

  // Slight boost if >= 3 non-trivial shared tokens
  const multiTokenBonus = sharedTokens.length >= 4 ? 1.08 : sharedTokens.length >= 3 ? 1.03 : 1.0;
  const score = Math.min(1.0, baseSim * penalty * multiTokenBonus);

  return {
    score: Number(score.toFixed(3)),
    baseJaccard: Number(baseSim.toFixed(3)),
    sharedTokens,
    conflictFlags,
  };
}

/**
 * Compute fee-adjusted arbitrage economics and conservative fractional Kelly allocation.
 */
export function evaluatePairEconomics(buyYes, buyNo, matchMeta) {
  const metaYes = PLATFORM_META[buyYes.platform] ?? { realMoney: false, feePct: 2.0, label: buyYes.platform };
  const metaNo = PLATFORM_META[buyNo.platform] ?? { realMoney: false, feePct: 2.0, label: buyNo.platform };

  const spreadPct = Number((Math.abs(buyNo.yesProb - buyYes.yesProb) * 100).toFixed(2));
  const combinedCost = Number((buyYes.yesProb + buyNo.noProb).toFixed(4));
  const grossArbEdgePct = Number(((1 - combinedCost) * 100).toFixed(2));
  const estimatedFeePct = Number((metaYes.feePct + metaNo.feePct).toFixed(2));
  const netArbEdgePct = Number((grossArbEdgePct - estimatedFeePct).toFixed(2));
  const roiOnCapitalPct = combinedCost > 0
    ? Number(((netArbEdgePct / (combinedCost * 100)) * 100).toFixed(2))
    : 0;

  const bothRealMoney = Boolean(metaYes.realMoney && metaNo.realMoney);
  const classification =
    bothRealMoney && netArbEdgePct > 0 && matchMeta.conflictFlags.length === 0
      ? "EXECUTABLE_ARB"
      : "SIGNAL_DIVERGENCE";

  // Quarter-Kelly sizing capped at 10% of bankroll for risk management
  const edgeDecimal = Math.max(0, netArbEdgePct / 100);
  const rawKelly = combinedCost > 0 && combinedCost < 1 ? edgeDecimal / (1 - combinedCost + 0.25) : 0;
  const quarterKellyPct = Number((Math.min(0.10, rawKelly * 0.25) * 100).toFixed(2));

  const liqYes = Number(buyYes.liquidityUsd ?? 0);
  const liqNo = Number(buyNo.liquidityUsd ?? 0);
  const liquidityBottleneckUsd = Number(Math.min(liqYes, liqNo).toFixed(2));

  const riskFlags = [...matchMeta.conflictFlags];
  if (!bothRealMoney) riskFlags.push("includes_play_money_signal_venue");
  if (liquidityBottleneckUsd < 500) riskFlags.push("low_liquidity_venue");
  if (matchMeta.score < 0.5) riskFlags.push("verify_resolution_criteria");

  const closeA = buyYes.closeTime ? Date.parse(buyYes.closeTime) : NaN;
  const closeB = buyNo.closeTime ? Date.parse(buyNo.closeTime) : NaN;
  let closeDeltaHours = null;
  if (Number.isFinite(closeA) && Number.isFinite(closeB)) {
    closeDeltaHours = Number((Math.abs(closeA - closeB) / 3600000).toFixed(1));
    if (closeDeltaHours > 168) riskFlags.push("close_time_gap_over_7d");
  }

  const agentThesis =
    classification === "EXECUTABLE_ARB"
      ? `Buy YES on ${metaYes.label} @ ${(buyYes.yesProb * 100).toFixed(1)}% + Buy NO on ${metaNo.label} @ ${(buyNo.noProb * 100).toFixed(1)}% (combined $${combinedCost.toFixed(3)} for $1.00 payout; est. net edge +${netArbEdgePct}% after ${estimatedFeePct}% fees). Suggested quarter-Kelly: ${quarterKellyPct}% bankroll.`
      : `Cross-venue probability divergence of ${spreadPct}pp between ${metaYes.label} (${(buyYes.yesProb * 100).toFixed(1)}%) and ${metaNo.label} (${(buyNo.yesProb * 100).toFixed(1)}%). Treat as directional signal; verify resolution wording before execution.`;

  return {
    recordType: "arbitrage_alert",
    classification,
    bothRealMoney,
    matchScore: matchMeta.score,
    sharedTokens: matchMeta.sharedTokens,
    spreadPct,
    grossArbEdgePct,
    estimatedFeePct,
    netArbEdgePct,
    roiOnCapitalPct,
    combinedYesNoCost: combinedCost,
    recommendedKellyPct: quarterKellyPct,
    liquidityBottleneckUsd,
    closeDeltaHours,
    riskFlags,
    agentThesis,
    buyYesPlatform: buyYes.platform,
    buyYesProb: buyYes.yesProb,
    buyYesQuestion: buyYes.question,
    buyYesUrl: buyYes.url,
    buyNoPlatform: buyNo.platform,
    buyNoProb: buyNo.noProb,
    buyNoQuestion: buyNo.question,
    buyNoUrl: buyNo.url,
    detectedAt: new Date().toISOString(),
  };
}

export function detectArbitragePairs(
  markets,
  { minSpreadPct = 5, minMatchScore = 0.35, excludeConflicts = false } = {}
) {
  const indexed = markets.map((m) => ({ m, tokens: tokenizeQuestion(m.question) }));
  const pairs = [];

  for (let i = 0; i < indexed.length; i += 1) {
    for (let j = i + 1; j < indexed.length; j += 1) {
      const a = indexed[i];
      const b = indexed[j];
      if (a.m.platform === b.m.platform) continue;

      const matchMeta = computeSemanticMatch(a.m.question, b.m.question, a.tokens, b.tokens);
      if (matchMeta.score < minMatchScore) continue;
      if (excludeConflicts && matchMeta.conflictFlags.length > 0) continue;

      const spreadPct = Math.abs(a.m.yesProb - b.m.yesProb) * 100;
      if (spreadPct < minSpreadPct) continue;

      const buyYes = a.m.yesProb < b.m.yesProb ? a.m : b.m;
      const buyNo = a.m.yesProb < b.m.yesProb ? b.m : a.m;

      pairs.push(evaluatePairEconomics(buyYes, buyNo, matchMeta));
    }
  }

  // Sort EXECUTABLE_ARB first, then highest net edge, then highest spread
  pairs.sort((x, y) => {
    if (x.classification !== y.classification) {
      return x.classification === "EXECUTABLE_ARB" ? -1 : 1;
    }
    if (y.netArbEdgePct !== x.netArbEdgePct) return y.netArbEdgePct - x.netArbEdgePct;
    return y.spreadPct - x.spreadPct;
  });

  return pairs;
}
