# Financial Agent Platform (invest-agent-api)

Node.js TypeScript multi-agent stock analysis platform exposing a **LangGraph.js Supervisor** (Researcher + Analyst agents) via **REST** and **MCP** (Model Context Protocol). Uses **Gemini**, **Financial Modeling Prep** (FMP), and **yahoo-finance2** for data. All API keys are read from environment variables (open-source safe).

**UI:** The companion React app (invest-agent-ui) provides Test, Market, News, Compare, Portfolio, Performance, Company, Earnings, and full API Docs with live test. Run the API first, then the UI (proxies `/api` to the API).

## Features

- **Supervisor architecture**: Central supervisor routes to Researcher (price, news, sentiment) and Analyst (RSI, moving averages).
- **Tools**: `get_market_data(ticker)`, `get_sentiment(ticker)`, RSI and moving averages; all validated with Zod.
- **FMP data chain**: Analysis pipeline chains FMP endpoints: **profile** (sector, industry) → **ratios** + **income statement** (Quality Score 0–100) → **quote** + **historical** (technical trend, 52-week high) → **news** (sentiment via Gemini) → synthesis into investment thesis. Optional **Massive** ([massive.com/docs](https://massive.com/docs)) enriches profile with company description, logo, icon, homepage, and address for snapshot, analyze, and compare.
- **REST**: `POST /v1/analyze` returns a structured investment thesis with optional **outlook** (BULLISH/NEUTRAL/BEARISH) and **prediction** (short-term AI view). Response includes `profile`, `qualityScore`, and `technicalTrend` in `dataUsed` when available. `POST /v1/views/analyze` runs batch analysis for a watchlist (multiple tickers).
- **Market views**: Track a watchlist and run AI analysis and predictions from the UI.
- **News tracker**: `GET /v1/news?ticker=X&limit=20&source=all|fmp|serper` returns recent headlines and snippets from **FMP** and/or **Serper** (Google News via [serper.dev](https://serper.dev)). With `SERPER_API_KEY` set, default `source=all` merges both; each item includes `source` ("fmp" or "serper").
- **News & Social Sentiment**: `GET /v1/sentiment?ticker=X` returns a **Sentiment Score** (-1 to 1) by scanning news from FMP and, when configured, **Serper** (Google News). Response includes `score`, `label`, `sourceCount`, and `sources` description.
- **Google Search**: `GET /v1/search?q=...&num=10` returns organic search results via Serper (requires **SERPER_API_KEY**) for company/market research.
- **Compare**: `POST /v1/compare` with 2–4 tickers returns side-by-side market data, profile, quality score, technical trend, and sentiment.
- **Portfolio**: `GET /v1/quotes?tickers=AAPL,MSFT` returns batch quotes (price, change) for portfolio valuation.
- **Sectors**: `GET /v1/sectors?date=YYYY-MM-DD` returns sector performance snapshot.
- **Company history performance**: `GET /v1/performance?ticker=X` returns 1M, 3M, 6M, 12M price returns (from historical EOD).
- **Earnings calendar**: `GET /v1/earnings?ticker=X&from=YYYY-MM-DD&to=YYYY-MM-DD` returns upcoming/past earnings (FMP).
- **Company snapshot**: `GET /v1/snapshot?ticker=X` returns profile, market data, quality score, technical trend, sentiment in one call.
- **MCP server**: Exposes tools over stdio for other AIs (e.g. Claude, Cursor): `get_market_data`, `get_sentiment`, `get_sentiment_score` (-1 to 1), `get_rsi`, `get_moving_averages`, `get_company_analysis` (profile + quality score + 52w trend).

## Requirements

- Node.js 20+
- API keys (see below)

## Setup

1. Clone and install:

   ```bash
   npm install --legacy-peer-deps
   ```

2. Copy env and add your keys:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` and set:

   - **FMP_API_KEY** – [Financial Modeling Prep](https://site.financialmodelingprep.com/) API key (profile, quote, ratios, income statement, news, historical).
   - **GEMINI_API_KEY** (or **GOOGLE_API_KEY**) – [Google AI Studio](https://aistudio.google.com/apikey) key for Gemini 1.5 Pro.

   Optional:

   - **PORT** – HTTP server port (default `3000`).
   - **MASSIVE_API_KEY** – [Massive](https://massive.com/docs) API key for rich content (company description, logo, icon, homepage, address). When set, profile/snapshot/analyze/compare responses are enriched with Massive data. **MASSIVE_BASE_URL** (default `https://api.massive.com`) can override the API base.
   - **SERPER_API_KEY** – [Serper](https://serper.dev) API key for Google News and Search. When set: `/v1/news` merges Serper news with FMP; `/v1/sentiment` uses both; `/v1/search` returns Google organic results.

3. Build and run:

   ```bash
   npm run build
   npm start
   ```

   Or for development with watch:

   ```bash
   npm run dev
   ```

## REST API

- **GET /health** – Health check. Response: `{ "ok": true, "version": "1.0.0", "dependencies": { "FMP", "GEMINI", "MASSIVE", "SERPER" } }` (each true if the corresponding API key is set).
- **POST /v1/analyze** – Run the supervisor (or simple mode) and return an investment thesis with optional **outlook** and **prediction**.

  **Request body (JSON):**

  ```json
  { "ticker": "AAPL", "simple": true }
  ```

  **Response (JSON):**

  ```json
  {
    "ticker": "AAPL",
    "thesis": "...",
    "summary": "...",
    "outlook": "BULLISH",
    "prediction": "Short-term view...",
    "dataUsed": {
      "marketData": { "ticker": "AAPL", "price": 150, "volume": 1000000, "pe": 28 },
      "profile": { "ticker": "AAPL", "sector": "Technology", "industry": "Consumer Electronics", "marketCap": 2500000000000 },
      "qualityScore": { "ticker": "AAPL", "score": 72, "sector": "Technology", "summary": "ROE 25%, D/E 1.2, Margin 22%" },
      "technicalTrend": { "ticker": "AAPL", "currentPrice": 150, "high52Week": 199, "low52Week": 124, "near52WeekHigh": false, "trend": "mid_range" },
      "sentiment": { "ticker": "AAPL", "score": 6, "summary": "..." },
      "rsi": { "ticker": "AAPL", "rsi": 55, "period": 14 },
      "movingAverages": { "ticker": "AAPL", "ma50": 148, "ma200": 145, "currentPrice": 150 }
    }
  }
  ```

  `outlook` is one of `BULLISH`, `NEUTRAL`, `BEARISH` (simple mode only). `prediction` is a one-sentence AI near-term view. All keys in `dataUsed` are optional. `profile` (sector, industry), `qualityScore` (0–100 from ratios + income), and `technicalTrend` (52w high/low, trend) come from the FMP chain.

- **POST /v1/views/analyze** – Batch analysis for a watchlist (market view). Returns AI analysis and prediction per ticker.

  **Request body (JSON):**

  ```json
  { "tickers": ["AAPL", "MSFT", "GOOGL"] }
  ```

  **Response (JSON):**

  ```json
  {
    "results": [
      {
        "ticker": "AAPL",
        "thesis": "...",
        "summary": "...",
        "outlook": "BULLISH",
        "prediction": "...",
        "dataUsed": { ... }
      }
    ]
  }
  ```

  Up to 20 tickers; uses simple mode (tools + one LLM call per ticker) with limited concurrency.

- **GET /v1/news** – Recent stock news. Query: `ticker`, `limit` (optional), `source` (`all` | `fmp` | `serper`, default `all`). Response: `{ ticker, items, sources }`; each item may include `source` ("fmp" or "serper") when both are used. Serper (Google News) is used when **SERPER_API_KEY** is set.

- **GET /v1/search** – Google organic search via Serper. Query: `q` (search query), `num` (optional, 1–20). Response: `{ q, results: [ { title, link, snippet? } ] }`. Requires **SERPER_API_KEY**.

- **GET /v1/sentiment** – News & Social Sentiment: score **-1 (bearish) to 1 (bullish)** from scanning recent news. Query: `ticker`. Response: `{ ticker, score, label?, summary?, sourceCount?, sources? }` where `label` is `bearish` | `neutral` | `bullish`, and `sourceCount` is the number of articles scanned.

- **GET /v1/quotes** – Batch quotes for portfolio. Query: `tickers` (comma-separated, max 30). Response: `{ quotes: [ { ticker, price, change?, changePercent?, volume? }, ... ] }`.

- **GET /v1/sectors** – Sector performance snapshot. Query: `date` (optional, default today). Response: `{ date, sectors: [ { sector, changePercent? }, ... ] }`.

- **POST /v1/compare** – Compare 2–4 tickers. Body: `{ "tickers": ["AAPL", "MSFT", "GOOGL"] }`. Response: `{ items: [ ... ] }`.

- **GET /v1/performance** – Company history performance. Query: `ticker`. Response: `{ ticker, periods: [ { period, startPrice, endPrice, high, low, returnPercent }, ... ] }` (1M, 3M, 6M, 12M).

- **GET /v1/earnings** – Earnings calendar. Query: `ticker` (optional), `from`, `to` (optional). Response: `{ earnings: [ { symbol, date, eps?, epsEstimated?, time? }, ... ] }`.

- **GET /v1/snapshot** – Company snapshot. Query: `ticker`. Response: `{ ticker, marketData, profile, qualityScore, technicalTrend, sentiment }`.

## Examples

**Health check (curl):**

```bash
curl -s http://localhost:3000/health
```

**News for ticker (curl):**

```bash
curl -s "http://localhost:3000/v1/news?ticker=AAPL&limit=10"
```

**Single-ticker analysis (curl):**

```bash
curl -X POST http://localhost:3000/v1/analyze \
  -H "Content-Type: application/json" \
  -d '{"ticker":"AAPL","simple":true}'
```

**Batch watchlist analysis (curl):**

```bash
curl -X POST http://localhost:3000/v1/views/analyze \
  -H "Content-Type: application/json" \
  -d '{"tickers":["AAPL","MSFT","GOOGL"]}'
```

**Single-ticker analysis (Node.js fetch):**

```js
const res = await fetch('http://localhost:3000/v1/analyze', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ticker: 'AAPL', simple: true }),
});
const data = await res.json();
console.log(data.thesis, data.outlook, data.prediction);
```

## MCP Server (stdio)

To use the tools from another AI (e.g. Claude Desktop, Cursor), run the MCP server over stdio:

```bash
npm run mcp:stdio
```

Configure your MCP client to run this command (e.g. `npx tsx src/mcp/stdio.ts` or `node dist/mcp/stdio.js` after build). The server exposes:

- **get_market_data** – `ticker`: price, volume, P/E.
- **get_sentiment** – `ticker`: sentiment score 1–10 from recent news.
- **get_sentiment_score** – `ticker`: sentiment -1 to 1 with label and source count (FMP + Serper when set).
- **get_rsi** – `ticker`, optional `period`: 14-period RSI.
- **get_moving_averages** – `ticker`: 50/200-day MAs and current price.
- **get_company_analysis** – `ticker`: profile (sector, industry, market cap), quality score (0–100), 52-week technical trend.

## Analysis pipeline (simple mode)

1. **Profile** – FMP `stable/profile?symbol=` → sector, industry (drives ratio relevance).
2. **Quality Score** – FMP `stable/ratios` + `stable/income-statement` → composite 0–100 (ROE, D/E, liquidity, margin, P/E; sector-aware).
3. **Technical trend** – FMP `stable/quote` + `stable/historical-price-eod/full` → 52-week high/low, near-52w-high flag.
4. **Sentiment** – FMP `stable/news/stock` + Gemini → score 1–10 and summary.
5. **Synthesis** – LLM combines all inputs into thesis, outlook, and prediction.

## Project layout

```
src/
  agents/       # LangGraph: researcher, analyst, supervisor (Gemini)
  tools/        # get_market_data, get_sentiment, RSI/MA; finance (FMP + Yahoo); chain (profile, quality score, technical trend)
  mcp/          # MCP server (stdio)
  schemas/      # Shared Zod schemas
  app.ts        # Hono routes (health, POST /v1/analyze, POST /v1/views/analyze)
  server.ts     # Node HTTP server
  index.ts      # Entry: env check, start server
```

## Documentation

Run the **invest-agent-ui** app and open **Docs** for:

- **Quick reference** – Table of all endpoints (method, path, description).
- **Setup** – Step-by-step env and run instructions.
- **REST API** – Request/response details per endpoint.
- **Examples** – curl and fetch snippets for health, analyze, compare, performance, earnings, snapshot, quotes, sectors.
- **Live test** – Run health, analyze, and batch analyze from the browser.
- **UI pages** – Table describing Test, Market, News, Compare, Portfolio, Performance, Company, Earnings.

## Safety

- All API keys are read from `process.env`; never hardcoded.
- Financial data is validated with Zod before being passed to the LLM or returned in REST/MCP.
- Errors do not leak API keys or stack traces to clients.

## License

ISC
