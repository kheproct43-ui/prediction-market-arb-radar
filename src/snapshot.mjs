#!/usr/bin/env node
/**
 * Generates a live cross-platform prediction market & arbitrage snapshot
 * into docs/data/latest.json for the public GitHub Pages dashboard & API feed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanAllPlatforms } from "./fetchers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, "../docs/data/latest.json");

const result = await scanAllPlatforms({
  platforms: ["polymarket", "kalshi", "manifold", "delphi"],
  limitPerPlatform: 80,
  minSpreadPct: 4,
  minMatchScore: 0.30,
  findArbitrage: true,
});

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(result, null, 2));

console.log(
  `Snapshot written to ${outPath}: ${result.totalMarkets} markets, ${result.totalArbitrageAlerts} alerts (${result.executableArbCount} executable) in ${result.durationMs}ms.`
);
