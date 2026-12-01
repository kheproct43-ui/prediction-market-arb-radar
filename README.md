# NEON ArbAgent — Prediction Market Odds & Arbitrage Radar (Apify Actor + MCP Server + Live Web Dashboard)

Real-time cross-platform prediction market intelligence, semantic arbitrage detection, fee-adjusted EV & Quarter-Kelly sizing across **Polymarket**, **Kalshi**, **Manifold**, and **Delphi** — **zero API keys and zero proxies required**.

- **Live Web Dashboard (Auto-Updated Every 2h)**: https://kheproct43-ui.github.io/prediction-market-arb-radar/
- **Live Raw JSON Feed**: https://kheproct43-ui.github.io/prediction-market-arb-radar/data/latest.json
- **Devpost Hackathon Submission Package**: [DEVPOST_SUBMISSION.md](./DEVPOST_SUBMISSION.md)

## Features
- **4 Live Prediction Venues (550+ Active Markets)**: Concurrent zero-proxy paginated fetchers for Polymarket (Gamma API), Kalshi (Trade API v2), Manifold (v0 API), and Delphi (Competition API).
- **Zero-False-Positive Semantic & Structural Matching (`src/analytics.mjs`)**: Extracts named entities, years (including EOY), months, calendar dates, numeric thresholds (`$100k`, `0.35%`, `25 bps`), negation polarity, and directional antonyms (`increase` vs `decrease` vs `no change`) to reject `entity_mismatch`, `polarity_mismatch`, `direction_mismatch`, `year_mismatch`, `month_mismatch`, and `threshold_mismatch` false positives.
- **Fee-Adjusted Net Arbitrage & Quarter-Kelly Sizing**: Computes `grossArbEdgePct`, `estimatedFeePct`, `netArbEdgePct`, `roiOnCapitalPct`, `recommendedKellyPct`, and classifies real-money **`EXECUTABLE_ARB`** vs play-money **`SIGNAL_DIVERGENCE`**.
- **Model Context Protocol (MCP) Server (`src/mcp-server.mjs`)**: Zero-dependency JSON-RPC 2.0 stdio server exposing 4 live tools for Claude Desktop, Cursor, and autonomous AI agents:
  - `scan_prediction_markets`
  - `detect_cross_platform_arbitrage`
  - `analyze_topic_spread`
  - `get_platform_health`
- **Apify Store Ready (`src/main.mjs`)**: Built with `.actor/actor.json`, `.actor/input_schema.json`, `Dockerfile`, and `Actor.charge` Pay-Per-Event hooks (`market-record`, `arbitrage-alert`).
- **x402 Pay-Per-Call HTTP API (Base USDC, `src/x402-handler.mjs`)**: Machine-native HTTP `402 Payment Required` monetization (x402 v1 + v2, settle-after-success via `facilitator.payai.network`, 0% marketplace fee on PayAPI Market):
  - `GET /api/v1/health` — Free status & metadata
  - `GET /api/v1/sample?q=bitcoin` — Free live 4-venue preview
  - `GET /.well-known/x402` — x402 discovery manifest
  - `GET /api/v1/arb-radar` — **$0.02 USDC** (Base) full 4-venue entity-verified arbitrage scan
  - `GET /api/v1/topic-spread?q=bitcoin` — **$0.01 USDC** (Base) cross-venue topic probability spread

## 1-Click Free Deployment (x402 API)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/kheproct43-ui/prediction-market-arb-radar&env=X402_PAY_TO&envDescription=Base%20USDC%20wallet%20address%20to%20receive%20x402%20payments)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/kheproct43-ui/prediction-market-arb-radar)

After deploying to Vercel or Render (free tier), register both paid routes on [PayAPI Market](https://payapi.market/) (0% fee, automated on-chain USDC canary verification) in one command:

```bash
npm run register:payapi -- --base-url https://YOUR-APP.vercel.app --email you@example.com
```

## Glama MCP Server Listing

[![kheproct43-ui/prediction-market-arb-radar MCP server](https://glama.ai/mcp/servers/kheproct43-ui/prediction-market-arb-radar/badges/score.svg)](https://glama.ai/mcp/servers/kheproct43-ui/prediction-market-arb-radar)

You can browse this server's tools, check its quality score, and test it online using [MCP Inspector](https://glama.ai/mcp/inspector) via its [Glama MCP server listing](https://glama.ai/mcp/servers/kheproct43-ui/prediction-market-arb-radar).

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
