const USER_AGENT = "PredictionMarketArbRadar/1.0 (+https://github.com/kheproct43-ui/prediction-market-arb-radar)";

const STOPWORDS = new Set([
  "will", "the", "a", "an", "in", "on", "of", "to", "for", "by", "at", "be",
  "is", "are", "was", "were", "or", "and", "from", "with", "that", "this",
  "before", "after", "during", "per", "official", "results", "win", "above",
  "below", "more", "than", "least", "yes", "no", "between", "into", "over"
]);

async function fetchJson(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function safeNum(val, fallback = null) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export async function fetchPolymarket(limit = 50) {
  const capped = Math.min(Math.max(1, limit), 500);
  const url = `https://gamma-api.polymarket.com/markets?limit=${capped}&active=true&closed=false&order=volume24hr&ascending=false`;
  const raw = await fetchJson(url);
  if (!Array.isArray(raw)) return [];

  const out = [];
  for (const m of raw) {
    let yesProb = null;
    let noProb = null;
    try {
      const prices = typeof m.outcomePrices === "string" ? JSON.parse(m.outcomePrices) : m.outcomePrices;
      if (Array.isArray(prices) && prices.length >= 2) {
        yesProb = safeNum(prices[0]);
        noProb = safeNum(prices[1]);
      }
    } catch {
      // ignore malformed outcomePrices
    }
    if (yesProb === null) continue;
    out.push({
      recordType: "market",
      platform: "polymarket",
      marketId: String(m.id ?? m.conditionId ?? ""),
      question: String(m.question ?? "").trim(),
      yesProb: Number(yesProb.toFixed(4)),
      noProb: noProb !== null ? Number(noProb.toFixed(4)) : Number((1 - yesProb).toFixed(4)),
      volume24hUsd: safeNum(m.volume24hr, 0),
      totalVolumeUsd: safeNum(m.volumeNum ?? m.volume, 0),
      liquidityUsd: safeNum(m.liquidityNum ?? m.liquidity, 0),
      closeTime: m.endDate ?? null,
      category: m.category ?? null,
      url: m.slug ? `https://polymarket.com/event/${m.slug}` : "https://polymarket.com",
      fetchedAt: new Date().toISOString(),
    });
  }
  return out;
}

export async function fetchKalshi(limit = 50) {
  const eventLimit = Math.min(Math.max(10, Math.ceil(limit / 2)), 100);
  const url = `https://api.elections.kalshi.com/trade-api/v2/events?status=open&with_nested_markets=true&limit=${eventLimit}`;
  const raw = await fetchJson(url);
  const events = Array.isArray(raw?.events) ? raw.events : [];

  const out = [];
  for (const ev of events) {
    const markets = Array.isArray(ev?.markets) ? ev.markets : [];
    for (const m of markets) {
      if (out.length >= limit) break;
      const yesBid = safeNum(m.yes_bid_dollars) ?? (safeNum(m.yes_bid) !== null ? safeNum(m.yes_bid) / 100 : null);
      const yesAsk = safeNum(m.yes_ask_dollars) ?? (safeNum(m.yes_ask) !== null ? safeNum(m.yes_ask) / 100 : null);
      const lastPrice = safeNum(m.last_price_dollars) ?? (safeNum(m.last_price) !== null ? safeNum(m.last_price) / 100 : null);

      let yesProb = null;
      if (yesBid !== null && yesAsk !== null && yesAsk > 0) {
        yesProb = (yesBid + yesAsk) / 2;
      } else if (lastPrice !== null && lastPrice > 0) {
        yesProb = lastPrice;
      } else if (yesAsk !== null && yesAsk > 0) {
        yesProb = yesAsk;
      }
      if (yesProb === null || yesProb <= 0 || yesProb >= 1) continue;

      out.push({
        recordType: "market",
        platform: "kalshi",
        marketId: String(m.ticker ?? ""),
        question: String(m.title ?? ev.title ?? m.ticker ?? "").trim(),
        yesProb: Number(yesProb.toFixed(4)),
        noProb: Number((1 - yesProb).toFixed(4)),
        volume24hUsd: safeNum(m.volume_24h, 0),
        totalVolumeUsd: safeNum(m.volume, 0),
        liquidityUsd: safeNum(m.liquidity_dollars ?? m.open_interest, 0),
        closeTime: m.close_time ?? m.expiration_time ?? null,
        category: ev.category ?? m.category ?? ev.series_ticker ?? null,
        url: ev.event_ticker
          ? `https://kalshi.com/markets/${ev.event_ticker}`
          : m.ticker
            ? `https://kalshi.com/markets/${m.ticker}`
            : "https://kalshi.com",
        fetchedAt: new Date().toISOString(),
      });
    }
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchManifold(limit = 50) {
  const capped = Math.min(Math.max(1, limit), 500);
  const url = `https://api.manifold.markets/v0/markets?limit=${capped}&sort=last-bet-time`;
  const raw = await fetchJson(url);
  if (!Array.isArray(raw)) return [];

  const out = [];
  for (const m of raw) {
    if (m.isResolved || m.outcomeType !== "BINARY") continue;
    const yesProb = safeNum(m.probability);
    if (yesProb === null) continue;
    out.push({
      recordType: "market",
      platform: "manifold",
      marketId: String(m.id ?? ""),
      question: String(m.question ?? "").trim(),
      yesProb: Number(yesProb.toFixed(4)),
      noProb: Number((1 - yesProb).toFixed(4)),
      volume24hUsd: safeNum(m.volume24Hours, 0),
      totalVolumeUsd: safeNum(m.volume, 0),
      liquidityUsd: safeNum(m.totalLiquidity, 0),
      closeTime: m.closeTime ? new Date(m.closeTime).toISOString() : null,
      category: null,
      url: m.url ?? "https://manifold.markets",
      fetchedAt: new Date().toISOString(),
    });
  }
  return out;
}

export async function fetchDelphi(limit = 50) {
  const url = "https://competition.delphi.fyi/markets.json";
  const raw = await fetchJson(url);
  const markets = Array.isArray(raw) ? raw : Array.isArray(raw?.markets) ? raw.markets : [];

  const out = [];
  for (const m of markets.slice(0, limit)) {
    const yesProb = safeNum(m?.odds?.yes);
    const noProb = safeNum(m?.odds?.no);
    if (yesProb === null) continue;
    const remJudge = safeNum(m?.potsRemaining?.judgement, 0) / 1e6;
    const remSettle = safeNum(m?.potsRemaining?.settlement, 0) / 1e6;
    out.push({
      recordType: "market",
      platform: "delphi",
      marketId: String(m.address ?? ""),
      question: String(m.question ?? "").trim(),
      yesProb: Number(yesProb.toFixed(4)),
      noProb: noProb !== null ? Number(noProb.toFixed(4)) : Number((1 - yesProb).toFixed(4)),
      volume24hUsd: 0,
      totalVolumeUsd: 0,
      liquidityUsd: Number((remJudge + remSettle).toFixed(2)),
      closeTime: m.closesAt ?? m.evidenceCutoffAt ?? null,
      category: m.categoryLabel ?? m.category ?? null,
      url: m.delphiUrl ?? "https://delphi.fyi",
      fetchedAt: new Date().toISOString(),
    });
  }
  return out;
}

export function tokenizeQuestion(text) {
  return new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
  );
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

export function detectArbitragePairs(markets, { minSpreadPct = 5, minMatchScore = 0.35 } = {}) {
  const indexed = markets.map((m) => ({ m, tokens: tokenizeQuestion(m.question) }));
  const pairs = [];

  for (let i = 0; i < indexed.length; i += 1) {
    for (let j = i + 1; j < indexed.length; j += 1) {
      const a = indexed[i];
      const b = indexed[j];
      if (a.m.platform === b.m.platform) continue;

      const sim = jaccardSimilarity(a.tokens, b.tokens);
      if (sim < minMatchScore) continue;

      const spreadPct = Math.abs(a.m.yesProb - b.m.yesProb) * 100;
      if (spreadPct < minSpreadPct) continue;

      const buyYes = a.m.yesProb < b.m.yesProb ? a.m : b.m;
      const buyNo = a.m.yesProb < b.m.yesProb ? b.m : a.m;
      const combinedCost = Number((buyYes.yesProb + buyNo.noProb).toFixed(4));
      const grossArbEdgePct = Number(((1 - combinedCost) * 100).toFixed(2));

      pairs.push({
        recordType: "arbitrage_alert",
        matchScore: Number(sim.toFixed(3)),
        spreadPct: Number(spreadPct.toFixed(2)),
        grossArbEdgePct,
        combinedYesNoCost: combinedCost,
        buyYesPlatform: buyYes.platform,
        buyYesProb: buyYes.yesProb,
        buyYesQuestion: buyYes.question,
        buyYesUrl: buyYes.url,
        buyNoPlatform: buyNo.platform,
        buyNoProb: buyNo.noProb,
        buyNoQuestion: buyNo.question,
        buyNoUrl: buyNo.url,
        detectedAt: new Date().toISOString(),
      });
    }
  }

  pairs.sort((x, y) => y.spreadPct - x.spreadPct);
  return pairs;
}
