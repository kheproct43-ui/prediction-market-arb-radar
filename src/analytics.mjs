const STOPWORDS = new Set([
  "will", "the", "a", "an", "in", "on", "of", "to", "for", "by", "at", "be",
  "is", "are", "was", "were", "or", "and", "from", "with", "that", "this",
  "before", "after", "during", "per", "official", "results", "win", "above",
  "below", "more", "than", "least", "yes", "no", "between", "into", "over",
  "have", "has", "had", "does", "did", "can", "could", "would", "should",
  "market", "price", "end", "next", "new", "any", "all", "its", "their", "not"
]);

const ENTITY_GENERIC = new Set([
  "will", "does", "did", "is", "are", "was", "were", "can", "could", "would",
  "should", "the", "a", "an", "in", "on", "of", "to", "for", "by", "at", "be",
  "what", "who", "when", "where", "how", "which", "next", "first", "last", "new",
  "prime", "minister", "president", "governor", "mayor", "senator", "chair",
  "leader", "ceo", "coach", "manager", "party", "election", "elections",
  "senate", "house", "congress", "parliament", "government", "court", "supreme",
  "super", "bowl", "world", "cup", "championship", "finals", "league", "open",
  "winner", "champion", "before", "after", "end", "year", "month", "day",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "yes", "no", "price", "market", "rate", "rates", "index", "total", "high", "low",
  "above", "below", "over", "under", "least", "most", "more", "less", "hit", "reach",
  "exceed", "win", "lose", "beat", "top", "best", "official", "annual", "monthly",
  "quarterly", "weekly", "daily", "yoy", "mom", "qoq"
]);

const MONTH_MAP = {
  january: "jan", jan: "jan",
  february: "feb", feb: "feb",
  march: "mar", mar: "mar",
  april: "apr", apr: "apr",
  may: "may",
  june: "jun", jun: "jun",
  july: "jul", jul: "jul",
  august: "aug", aug: "aug",
  september: "sep", sep: "sep", sept: "sep",
  october: "oct", oct: "oct",
  november: "nov", nov: "nov",
  december: "dec", dec: "dec",
};

const ALIAS_MAP = {
  btc: "bitcoin",
  eth: "ethereum",
  sol: "solana",
  xrp: "ripple",
  fed: "federal",
  fomc: "federal",
  gop: "republican",
  dems: "democrat",
  usa: "us",
};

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
      .map((t) => ALIAS_MAP[t] ?? t)
  );
}

/**
 * Extract normalized numeric thresholds, years, and months from a market question
 * so we avoid matching "$100k" with "$150k", "2027" with "2046", or "Nov" with "Dec".
 */
export function extractNumericSignatures(text) {
  const s = String(text || "").toLowerCase();
  const years = new Set();
  const thresholds = new Set();
  const months = new Set();

  for (const m of s.matchAll(/\b((?:19|20)\d{2})\b/g)) {
    years.add(m[1]);
  }
  if (years.size === 0 && /\b(eoy|end of the year|end of year|this year)\b/i.test(s)) {
    years.add(String(new Date().getUTCFullYear()));
  }
  // Remove calendar day-of-month numbers (e.g. "December 31", "Dec 4") before extracting price/metric thresholds
  const withoutDates = s.replace(
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?\b/g,
    " "
  );
  for (const m of withoutDates.matchAll(/(\$?\d+(?:,\d{3})*(?:\.\d+)?)\s*(%|k|m|b|bps)?(?![a-z0-9])/g)) {
    const rawNum = m[1].replace(/[$,]/g, "");
    const unit = m[2] || "";
    if (/^(?:19|20)\d{2}$/.test(rawNum) && !unit) continue;
    thresholds.add(`${rawNum}${unit}`);
  }
  for (const m of s.matchAll(/\b([a-z]{3,9})\b/g)) {
    const norm = MONTH_MAP[m[1]];
    if (norm) months.add(norm);
  }
  return { years, thresholds, months };
}

/**
 * Detect whether a question is framed in the negative ("not solved", "won't", "never").
 */
export function hasNegationPolarity(text) {
  return /\b(not|never|won't|will\s+not|does\s+not|doesn't|no\s+longer|fail\s+to|fails\s+to|without)\b/i.test(
    String(text || "")
  );
}

/**
 * Detect directional / antonym polarity ("increase" vs "decrease" vs "no change", "above" vs "below").
 */
export function extractDirection(text) {
  const s = String(text || "").toLowerCase();
  if (/\b(no change|unchanged|hold steady|keep rates unchanged|pause)\b/.test(s)) return "unchanged";
  const hasUp = /\b(increase|raise|hike|higher|rise|rises|rising|exceed|above|over|more than|at least)\b/.test(s);
  const hasDown = /\b(decrease|cut|lower|fall|falls|falling|drop|drops|below|under|less than|at most)\b/.test(s);
  if (hasUp && !hasDown) return "up";
  if (hasDown && !hasUp) return "down";
  return null;
}

/**
 * Extract distinctive proper-noun entities (e.g. candidate/person/team/org names)
 * so "Benny Gantz ... PM of Israel" never matches "Gadi Eizenkot ... PM of Israel".
 */
export function extractNamedEntities(text) {
  const cleaned = String(text || "").replace(/[?!.,:;"'()[\]{}]/g, " ");
  const words = cleaned.split(/\s+/).filter(Boolean);
  const entities = new Set();

  let i = 0;
  while (i < words.length) {
    const w = words[i];
    const isCap = /^[A-Z][a-zA-Z0-9'-]*$/.test(w);
    const low = w.toLowerCase();
    if (isCap && !ENTITY_GENERIC.has(low) && low.length >= 2) {
      // Group consecutive distinctive capitalized tokens into a single entity phrase
      const phrase = [ALIAS_MAP[low] ?? low];
      let j = i + 1;
      while (j < words.length) {
        const w2 = words[j];
        const low2 = w2.toLowerCase();
        if (/^[A-Z][a-zA-Z0-9'-]*$/.test(w2) && !ENTITY_GENERIC.has(low2) && low2.length >= 2) {
          phrase.push(ALIAS_MAP[low2] ?? low2);
          j += 1;
        } else {
          break;
        }
      }
      entities.add(phrase.join(" "));
      i = j;
    } else {
      i += 1;
    }
  }
  return entities;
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
 * Semantic similarity score combining token Jaccard + numeric/year/month/polarity/entity checks.
 * Returns { score, baseJaccard, sharedTokens, conflictFlags }.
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
      penalty *= 0.25;
    }
  }

  if (numA.months.size === 1 && numB.months.size === 1) {
    const [mA] = numA.months;
    const [mB] = numB.months;
    if (mA !== mB) {
      conflictFlags.push("month_mismatch");
      penalty *= 0.35;
    }
  }

  if (numA.thresholds.size > 0 && numB.thresholds.size > 0) {
    let threshOverlap = false;
    for (const th of numA.thresholds) {
      if (numB.thresholds.has(th)) threshOverlap = true;
    }
    if (!threshOverlap) {
      conflictFlags.push("threshold_mismatch");
      penalty *= 0.3;
    }
  }

  if (hasNegationPolarity(qA) !== hasNegationPolarity(qB)) {
    conflictFlags.push("polarity_mismatch");
    penalty *= 0.2;
  }

  const dirA = extractDirection(qA);
  const dirB = extractDirection(qB);
  if (dirA && dirB && dirA !== dirB) {
    conflictFlags.push("direction_mismatch");
    penalty *= 0.2;
  }

  // Entity mismatch check: if both sides have distinctive proper-noun entities
  // that do NOT appear in full on the other side (e.g. "israel katz" vs "gadi eizenkot"),
  // penalize heavily and flag entity_mismatch.
  const entA = extractNamedEntities(qA);
  const entB = extractNamedEntities(qB);
  if (entA.size > 0 && entB.size > 0) {
    const unmatchedA = [...entA].filter((e) => !entB.has(e) && !e.split(" ").every((tok) => tokensB.has(tok)));
    const unmatchedB = [...entB].filter((e) => !entA.has(e) && !e.split(" ").every((tok) => tokensA.has(tok)));
    if (unmatchedA.length > 0 && unmatchedB.length > 0) {
      conflictFlags.push("entity_mismatch");
      penalty *= 0.2;
    }
  }

  // Slight boost if >= 3 non-trivial shared tokens and zero conflicts
  const multiTokenBonus =
    conflictFlags.length === 0
      ? sharedTokens.length >= 4
        ? 1.08
        : sharedTokens.length >= 3
          ? 1.03
          : 1.0
      : 1.0;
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
