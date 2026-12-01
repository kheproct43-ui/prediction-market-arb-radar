# Zyrelyx Global AI Hackathon — Devpost Submission Package

- **Project Name**: NEON ArbAgent — Autonomous Cross-Platform Prediction Market Arbitrage Radar & MCP Server
- **Tagline**: Real-time multi-venue prediction market intelligence, fee-adjusted arbitrage detection, Kelly sizing, and zero-key MCP server across Polymarket, Kalshi, Manifold, and Delphi.
- **GitHub Repository**: https://github.com/kheproct43-ui/prediction-market-arb-radar
- **Live Interactive Demo**: https://kheproct43-ui.github.io/prediction-market-arb-radar/
- **Live Raw JSON Feed**: https://kheproct43-ui.github.io/prediction-market-arb-radar/data/latest.json
- **Target Hackathon**: Zyrelyx Global AI Hackathon (`https://zyrelyx-global-ai-hackathon.devpost.com/`, $15,000 USD, Dec 1–7, 2026)

---

## Inspiration
Prediction markets (Polymarket, Kalshi, Delphi, Manifold) have become the sharpest real-time probability oracles for macroeconomics, geopolitics, crypto, and tech — yet liquidity is fragmented across incompatible APIs, currencies, and fee structures. AI agents and quantitative traders waste hours scraping venues individually or get burned by naive text matching that pairs incompatible strike prices (`$100k` vs `$150k`) or years (`2026` vs `2028`).

## What It Does
**NEON ArbAgent** is an autonomous, zero-proxy multi-venue intelligence engine that runs in three form factors from one unified codebase:
1. **Live Autonomous Web Radar (GitHub Pages + GitHub Actions)**: Refreshes every 2 hours across 4 live prediction markets (Polymarket, Kalshi, Manifold, Delphi), detects cross-venue probability spreads, and provides an interactive **Quarter-Kelly Bankroll Sizing Calculator**.
2. **Model Context Protocol (MCP) Server (`src/mcp-server.mjs`)**: Zero-dependency JSON-RPC 2.0 stdio server exposing 4 live tools (`scan_prediction_markets`, `detect_cross_platform_arbitrage`, `analyze_topic_spread`, `get_platform_health`) so Claude Desktop, Cursor, or autonomous trading agents can query real-time odds and arbitrage opportunities directly.
3. **Commercial Apify Actor (`src/main.mjs`)**: Ready-to-monetize Pay-Per-Event Apify Store Actor (`market-record` and `arbitrage-alert` billing events) with structured JSON dataset outputs.

## How We Built It
- **Parallel Zero-Proxy Venue Fetchers (`src/fetchers.mjs`)**: Queries Polymarket Gamma API, Kalshi Elections Trade API v2, Manifold v0 API, and Delphi Competition API concurrently in ~1.5 seconds with deterministic normalization (`yesProb`, `noProb`, `liquidityUsd`, `volume24hUsd`, `closeTime`).
- **Semantic & Quantitative Analytics Engine (`src/analytics.mjs`)**:
  - Extracts numeric thresholds and years (`extractNumericSignatures`) to penalize/flag `year_mismatch` and `threshold_mismatch` false positives.
  - Computes fee-adjusted `netArbEdgePct`, `roiOnCapitalPct`, `liquidityBottleneckUsd`, `closeDeltaHours`, and conservative **Quarter-Kelly** capital allocation (`recommendedKellyPct`, capped at 10%).
  - Separates real-money **`EXECUTABLE_ARB`** pairs from play-money **`SIGNAL_DIVERGENCE`** alerts and generates natural-language `agentThesis` trade briefs.
- **Zero-Cost Autonomous Operations**: GitHub Actions cron workflow runs `node src/snapshot.mjs` every 2 hours and publishes updated live snapshots directly to GitHub Pages.

## Challenges We Ran Into
- Handling heterogeneous venue schemas (Kalshi's nested event/market bid-ask dollars vs Polymarket's JSON-stringified `outcomePrices` vs Delphi's 6-decimal USDC pot units).
- Preventing false-positive arbitrage alerts when two venues ask nearly identical questions with different numeric thresholds or expiration years.

## Accomplishments That We're Proud Of
- Sub-2-second live 4-venue scan with **0 API keys** and **0 proxy costs**.
- 100% passing automated test suite covering fetchers, semantic conflict detection, fee-adjusted Kelly math, and MCP JSON-RPC protocol compliance.
- Truly autonomous, live public deployment updating 24/7 on GitHub Pages.

## What's Next
- Publishing the Actor on Apify Store with Pay-Per-Event monetization and listing the MCP server in public MCP registries.
- Adding orderbook depth slippage simulation and webhook/Telegram alerting for `EXECUTABLE_ARB` pairs exceeding +3% net edge.
