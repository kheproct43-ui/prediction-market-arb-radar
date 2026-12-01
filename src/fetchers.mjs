import {
  tokenizeQuestion,
  jaccardSimilarity,
  detectArbitragePairs,
  computeSemanticMatch,
  evaluatePairEconomics,
  PLATFORM_META,
} from "./analytics.mjs";

export {
  tokenizeQuestion,
  jaccardSimilarity,
  detectArbitragePairs,
  computeSemanticMatch,
  evaluatePairEconomics,
  PLATFORM_META,
};

const USER_AGENT = "PredictionMarketArbRadar/2.0 (+https://github.com/kheproct43-ui/prediction-market-arb-radar)";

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
  const out = [];
  const pageSize = Math.min(capped, 100);
  const maxPages = Math.min(Math.ceil(capped / pageSize), 5);

  for (let page = 0; page < maxPages && out.length < capped; page += 1) {
    const offset = page * pageSize;
    const url = `https://gamma-api.polymarket.com/markets?limit=${pageSize}&offset=${offset}&active=true&closed=false&order=volume24hr&ascending=false`;
    const raw = await fetchJson(url);
    if (!Array.isArray(raw) || raw.length === 0) break;

    for (const m of raw) {
      if (out.length >= capped) break;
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
    if (raw.length < pageSize) break;
  }
  return out;
}

export async function fetchKalshi(limit = 50) {
  const out = [];
  let cursor = "";
  const maxPages = Math.min(Math.ceil(limit / 60) + 1, 5);

  for (let page = 0; page < maxPages && out.length < limit; page += 1) {
    const pageLimit = Math.min(Math.max(20, Math.ceil((limit - out.length) / 2)), 100);
    const cursorParam = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const url = `https://api.elections.kalshi.com/trade-api/v2/events?status=open&with_nested_markets=true&limit=${pageLimit}${cursorParam}`;
    const raw = await fetchJson(url);
    const events = Array.isArray(raw?.events) ? raw.events : [];
    if (events.length === 0) break;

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

    cursor = raw?.cursor ?? "";
    if (!cursor) break;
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

export const PLATFORM_FETCHERS = {
  polymarket: fetchPolymarket,
  kalshi: fetchKalshi,
  manifold: fetchManifold,
  delphi: fetchDelphi,
};

/**
 * Unified multi-venue scan used by the Apify Actor, MCP Server, CLI, and live web snapshotter.
 */
export async function scanAllPlatforms({
  platforms = ["polymarket", "kalshi", "manifold", "delphi"],
  query = "",
  limitPerPlatform = 50,
  minLiquidity = 0,
  findArbitrage = true,
  minSpreadPct = 5,
  minMatchScore = 0.35,
  excludeConflicts = false,
} = {}) {
  const startedAt = Date.now();
  const activePlatforms = platforms.filter((p) => PLATFORM_FETCHERS[p]);
  const platformStats = {};
  const platformErrors = [];

  const results = await Promise.allSettled(
    activePlatforms.map(async (p) => {
      const t0 = Date.now();
      const list = await PLATFORM_FETCHERS[p](limitPerPlatform);
      platformStats[p] = {
        status: "ok",
        count: list.length,
        latencyMs: Date.now() - t0,
        realMoney: PLATFORM_META[p]?.realMoney ?? false,
      };
      return list;
    })
  );

  let markets = [];
  results.forEach((r, idx) => {
    const p = activePlatforms[idx];
    if (r.status === "fulfilled") {
      markets.push(...r.value);
    } else {
      const msg = String(r.reason?.message ?? r.reason);
      platformErrors.push(`${p}: ${msg}`);
      platformStats[p] = { status: "error", count: 0, error: msg };
    }
  });

  const q = String(query ?? "").trim().toLowerCase();
  if (q) {
    markets = markets.filter((m) =>
      `${m.question} ${m.category ?? ""}`.toLowerCase().includes(q)
    );
  }
  if (minLiquidity > 0) {
    markets = markets.filter((m) => (m.liquidityUsd ?? 0) >= minLiquidity);
  }

  const arbitragePairs = findArbitrage
    ? detectArbitragePairs(markets, { minSpreadPct, minMatchScore, excludeConflicts })
    : [];

  return {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    platformsQueried: activePlatforms,
    platformStats,
    platformErrors,
    totalMarkets: markets.length,
    totalArbitrageAlerts: arbitragePairs.length,
    executableArbCount: arbitragePairs.filter((p) => p.classification === "EXECUTABLE_ARB").length,
    markets,
    arbitragePairs,
  };
}
