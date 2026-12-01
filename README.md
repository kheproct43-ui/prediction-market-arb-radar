# Prediction Market Odds & Arbitrage Radar (Polymarket, Kalshi, Manifold, Delphi)

Fetch real-time, normalized prediction market odds across **Polymarket**, **Kalshi**, **Manifold**, and **Delphi** in a single sub-5-second run — and automatically detect cross-platform probability spreads and arbitrage opportunities.

## Why use this Actor?
- **4 platforms in 1 normalized JSON schema**: No more stitching separate scrapers for Polymarket Gamma API, Kalshi Trade API v2, Manifold v0, and Delphi.
- **Built-in Cross-Platform Arbitrage Detector**: Matches equivalent markets across platforms and calculates exact `spreadPct`, `combinedYesNoCost`, and `grossArbEdgePct`.
- **Zero proxies required**: Uses fast, reliable official public endpoints so compute costs stay minimal.
- **AI Agent & MCP ready**: Structured JSON dataset output works out of the box with Apify MCP Server, n8n, LangChain, CrewAI, and automated quant pipelines.

## Input Example

```json
{
  "platforms": ["polymarket", "kalshi", "manifold", "delphi"],
  "query": "",
  "limitPerPlatform": 50,
  "minLiquidity": 0,
  "findArbitrage": true,
  "minSpreadPct": 5,
  "minMatchScore": 0.35
}
```

## Output Examples

### Market Record (`recordType: "market"`)
```json
{
  "recordType": "market",
  "platform": "polymarket",
  "marketId": "559651",
  "question": "Xi Jinping out before 2027?",
  "yesProb": 0.085,
  "noProb": 0.915,
  "volume24hUsd": 142310.5,
  "totalVolumeUsd": 2841200.12,
  "liquidityUsd": 412725.58,
  "closeTime": "2027-01-01T04:59:00Z",
  "category": "Politics",
  "url": "https://polymarket.com/event/xi-jinping-out-before-2027",
  "fetchedAt": "2026-12-01T17:45:00.000Z"
}
```

### Arbitrage Alert (`recordType: "arbitrage_alert"`)
```json
{
  "recordType": "arbitrage_alert",
  "matchScore": 0.75,
  "spreadPct": 12.0,
  "grossArbEdgePct": 12.0,
  "combinedYesNoCost": 0.88,
  "buyYesPlatform": "polymarket",
  "buyYesProb": 0.42,
  "buyYesQuestion": "Will Bitcoin reach $150,000 before 2027?",
  "buyYesUrl": "https://polymarket.com/event/btc-150k",
  "buyNoPlatform": "kalshi",
  "buyNoProb": 0.46,
  "buyNoQuestion": "Bitcoin reach $150,000 before 2027",
  "buyNoUrl": "https://kalshi.com/markets/BTC150K",
  "detectedAt": "2026-12-01T17:45:00.000Z"
}
```

## Monetization (Pay-Per-Event)
Configured for Apify Pay-Per-Event (`market-record` and `arbitrage-alert` events) with graceful local execution fallback.
