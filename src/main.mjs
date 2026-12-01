import { Actor, log } from "apify";
import {
  fetchPolymarket,
  fetchKalshi,
  fetchManifold,
  fetchDelphi,
  detectArbitragePairs,
} from "./fetchers.mjs";

const PLATFORM_FETCHERS = {
  polymarket: fetchPolymarket,
  kalshi: fetchKalshi,
  manifold: fetchManifold,
  delphi: fetchDelphi,
};

async function safeCharge(eventName, count) {
  if (!count || count <= 0) return;
  try {
    if (typeof Actor.charge === "function") {
      await Actor.charge({ eventName, count });
    }
  } catch (err) {
    // Gracefully ignore when PPE is not configured (e.g., local test or free tier)
    log.debug(`PPE charge skipped (${eventName} x${count}): ${err.message}`);
  }
}

await Actor.main(async () => {
  const input = (await Actor.getInput()) ?? {};
  const platforms = Array.isArray(input.platforms) && input.platforms.length > 0
    ? input.platforms
    : ["polymarket", "kalshi", "manifold", "delphi"];
  const query = String(input.query ?? "").trim().toLowerCase();
  const limitPerPlatform = Number(input.limitPerPlatform ?? 50);
  const minLiquidity = Number(input.minLiquidity ?? 0);
  const findArbitrage = input.findArbitrage !== false;
  const minSpreadPct = Number(input.minSpreadPct ?? 5);
  const minMatchScore = Number(input.minMatchScore ?? 0.35);

  log.info("Starting Prediction Market Odds & Arbitrage Radar", {
    platforms,
    query: query || "(all)",
    limitPerPlatform,
    minLiquidity,
    findArbitrage,
  });

  const results = await Promise.allSettled(
    platforms
      .filter((p) => PLATFORM_FETCHERS[p])
      .map(async (p) => {
        const list = await PLATFORM_FETCHERS[p](limitPerPlatform);
        log.info(`Fetched ${list.length} active markets from ${p}`);
        return list;
      })
  );

  let allMarkets = [];
  const platformErrors = [];
  for (const r of results) {
    if (r.status === "fulfilled") {
      allMarkets.push(...r.value);
    } else {
      platformErrors.push(String(r.reason?.message ?? r.reason));
      log.warning(`Platform fetch failed: ${r.reason?.message ?? r.reason}`);
    }
  }

  if (query) {
    allMarkets = allMarkets.filter((m) =>
      `${m.question} ${m.category ?? ""}`.toLowerCase().includes(query)
    );
  }
  if (minLiquidity > 0) {
    allMarkets = allMarkets.filter((m) => (m.liquidityUsd ?? 0) >= minLiquidity);
  }

  const arbPairs = findArbitrage
    ? detectArbitragePairs(allMarkets, { minSpreadPct, minMatchScore })
    : [];

  if (allMarkets.length > 0) {
    await Actor.pushData(allMarkets);
    await safeCharge("market-record", allMarkets.length);
  }
  if (arbPairs.length > 0) {
    await Actor.pushData(arbPairs);
    await safeCharge("arbitrage-alert", arbPairs.length);
  }

  const summary = {
    totalMarkets: allMarkets.length,
    totalArbitrageAlerts: arbPairs.length,
    platformsQueried: platforms,
    platformErrors,
    generatedAt: new Date().toISOString(),
  };
  await Actor.setValue("SUMMARY", summary);
  log.info("Run complete", summary);
});
