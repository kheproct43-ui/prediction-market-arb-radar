# NEON ArbAgent — Prediction Market Odds & Arbitrage Radar (Apify Actor + MCP Server + Live Web Dashboard)

Real-time cross-platform prediction market intelligence, semantic arbitrage detection, fee-adjusted EV & Quarter-Kelly sizing across **Polymarket**, **Kalshi**, **Manifold**, and **Delphi** — **zero API keys and zero proxies required**.

- **Live Web Dashboard (Auto-Updated Every 2h)**: https://kheproct43-ui.github.io/prediction-market-arb-radar/
- **Live Raw JSON Feed**: https://kheproct43-ui.github.io/prediction-market-arb-radar/data/latest.json
- **Devpost Hackathon Submission Package**: [DEVPOST_SUBMISSION.md](./DEVPOST_SUBMISSION.md)

## Features
- **4 Live Prediction Venues in ~1.3s**: Concurrent zero-proxy fetchers for Polymarket (Gamma API), Kalshi (Trade API v2), Manifold (v0 API), and Delphi (Competition API).
- **Semantic & Numeric-Aware Matching (`src/analytics.mjs`)**: Extracts years and numeric thresholds (`$100k`, `0.35%`, `2026`) to penalize and flag `year_mismatch` and `threshold_mismatch` false positives.
- **Fee-Adjusted Net Arbitrage & Quarter-Kelly Sizing**: Computes `grossArbEdgePct`, `estimatedFeePct`, `netArbEdgePct`, `roiOnCapitalPct`, `recommendedKellyPct`, and classifies real-money **`EXECUTABLE_ARB`** vs play-money **`SIGNAL_DIVERGENCE`**.
- **Model Context Protocol (MCP) Server (`src/mcp-server.mjs`)**: Zero-dependency JSON-RPC 2.0 stdio server exposing 4 live tools for Claude Desktop, Cursor, and autonomous AI agents:
  - `scan_prediction_markets`
  - `detect_cross_platform_arbitrage`
  - `analyze_topic_spread`
  - `get_platform_health`
- **Apify Store Ready (`src/main.mjs`)**: Built with `.actor/actor.json`, `.actor/input_schema.json`, `Dockerfile`, and `Actor.charge` Pay-Per-Event hooks (`market-record`, `arbitrage-alert`).

## Quick Start

```bash
npm install
npm test          # Run unit, live 4-venue smoke, and MCP protocol tests
npm run snapshot  # Generate fresh docs/data/latest.json live feed
npm run mcp       # Start MCP stdio server for AI agents
npm start         # Run as Apify Actor locally
```

## MCP Client Configuration (Claude Desktop / Cursor)

```json
{
  "mcpServers": {
    "prediction-market-arb-radar": {
      "command": "node",
      "args": ["/path/to/prediction-market-arb-radar/src/mcp-server.mjs"]
    }
  }
}
```
