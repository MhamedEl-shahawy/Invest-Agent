import { HumanMessage } from "@langchain/core/messages";
import { Hono } from "hono";
import {
  AnalyzeRequestSchema,
  AnalyzeResponseSchema,
  BatchAnalyzeRequestSchema,
  CompareRequestSchema,
  REQUIRED_FROM_ANALYST,
  REQUIRED_FROM_RESEARCHER,
  type AnalyzeResponse,
  type Outlook,
} from "./schemas/index.js";
import { supervisorApp } from "./agents/supervisor.js";
import { llm } from "./agents/llm.js";
import { getMarketData } from "./tools/getPrice.js";
import { getSentiment, getSentimentScore } from "./tools/getSentiment.js";
import { getRsi, getMovingAverages } from "./tools/technical.js";
import { fetchChainedData } from "./tools/chain.js";
import { fmpStockNewsItems, fmpBatchQuote, fmpSectorPerformance, computePricePerformance, fmpEarningsCalendar } from "./tools/finance.js";
import { serperNews, serperSearch } from "./tools/serper.js";

const OUTLOOKS: Outlook[] = ["BULLISH", "NEUTRAL", "BEARISH"];
function parseOutlookAndPrediction(text: string): { thesis: string; outlook?: Outlook; prediction?: string } {
  let thesis = text.trim();
  let outlook: Outlook | undefined;
  let prediction: string | undefined;
  const outlookMatch = thesis.match(/\nOutlook:\s*(BULLISH|NEUTRAL|BEARISH)\s*$/im)
    || thesis.match(/Outlook:\s*(BULLISH|NEUTRAL|BEARISH)\s*$/im);
  if (outlookMatch) {
    outlook = OUTLOOKS.includes(outlookMatch[1] as Outlook) ? (outlookMatch[1] as Outlook) : undefined;
    thesis = thesis.slice(0, thesis.lastIndexOf(outlookMatch[0])).trim();
  }
  const predMatch = thesis.match(/\nPrediction:\s*(.+?)\s*$/ims) || thesis.match(/Prediction:\s*(.+?)\s*$/im);
  if (predMatch) {
    prediction = predMatch[1].trim();
    thesis = thesis.slice(0, thesis.lastIndexOf(predMatch[0])).trim();
  }
  return { thesis, outlook, prediction };
}

const ANALYZE_TIMEOUT_MS = Number(process.env.ANALYZE_TIMEOUT_MS) || 120_000; // 2 min default

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(message)), ms)
    ),
  ]);
}

const NEED_MORE_DATA_MESSAGE =
  "I need more data to provide a comprehensive analysis. Once I have this information, I can construct the investment thesis, outlook, and prediction. This is not investment advice.";

/** Build thesis + outlook + prediction from tool data using a single LLM call (no supervisor). When no data is available, returns structured "need data" response without calling the LLM. */
async function buildSimpleThesis(
  ticker: string,
  data: {
    marketData: Awaited<ReturnType<typeof getMarketData>>;
    sentiment: Awaited<ReturnType<typeof getSentiment>>;
    rsi: Awaited<ReturnType<typeof getRsi>>;
    movingAverages: Awaited<ReturnType<typeof getMovingAverages>>;
    chained?: Awaited<ReturnType<typeof fetchChainedData>> | null;
  }
): Promise<{
  thesis: string;
  outlook?: Outlook;
  prediction?: string;
  requiredFromResearcher?: string[];
  requiredFromAnalyst?: string[];
}> {
  const parts: string[] = [];
  if (data.chained?.profile) {
    const p = data.chained.profile;
    if (p.companyName || p.description) {
      const about = [p.companyName, p.description].filter(Boolean).join(" — ");
      parts.push(`Company: ${about}`);
    }
    parts.push(`Sector: ${p.sector ?? "N/A"}, Industry: ${p.industry ?? "N/A"}`);
  }
  if (data.marketData) parts.push(`Price: $${data.marketData.price}, Volume: ${data.marketData.volume}, P/E: ${data.marketData.pe ?? "N/A"}`);
  if (data.chained?.qualityScore) {
    const q = data.chained.qualityScore;
    parts.push(`Quality Score: ${q.score}/100${q.summary ? ` (${q.summary})` : ""}`);
  }
  if (data.chained?.technicalTrend) {
    const t = data.chained.technicalTrend;
    const near = t.near52WeekHigh ? "; near 52-week high" : "";
    parts.push(`Technical: $${t.currentPrice}, 52w high: ${t.high52Week ?? "N/A"}, 52w low: ${t.low52Week ?? "N/A"}${near}. Trend: ${t.trend ?? "N/A"}`);
  }
  if (data.sentiment) parts.push(`Sentiment: ${data.sentiment.score}/10. ${data.sentiment.summary ?? ""}`);
  if (data.rsi) parts.push(`RSI(14): ${data.rsi.rsi}`);
  if (data.movingAverages) parts.push(`MA50: ${data.movingAverages.ma50 ?? "N/A"}, MA200: ${data.movingAverages.ma200 ?? "N/A"}, Price: $${data.movingAverages.currentPrice}`);
  if (parts.length === 0) {
    return {
      thesis: NEED_MORE_DATA_MESSAGE.replace("this information", "the data listed below"),
      requiredFromResearcher: [...REQUIRED_FROM_RESEARCHER],
      requiredFromAnalyst: [...REQUIRED_FROM_ANALYST],
    };
  }
  const context = parts.join("\n");
  const res = await llm.invoke([
    new HumanMessage(
      `You are a financial analyst. Given the following data for ${ticker}, write:
1) A short investment thesis (2–4 sentences): use sector and quality score for fundamentals, technical trend (e.g. 52w high), sentiment, and conclusion.
2) On the next line write exactly: Outlook: BULLISH or Outlook: NEUTRAL or Outlook: BEARISH
3) On the next line write: Prediction: (one short sentence with your near-term price or trend prediction)
4) End with: This is not investment advice.

Data:\n${context}`
    ),
  ]);
  const text = typeof res.content === "string" ? res.content : Array.isArray(res.content) ? (res.content as Array<{ type?: string; text?: string }>).map((p) => p.text ?? "").join("") : "";
  const raw = text.trim() || "Analysis could not be produced.";
  const parsed = parseOutlookAndPrediction(raw);
  let thesis = parsed.thesis || raw;
  const disclaimer = "This is not investment advice.";
  if (!thesis.toLowerCase().includes(disclaimer.toLowerCase())) {
    thesis = thesis.trimEnd() + (thesis.endsWith(".") ? " " : ". ") + disclaimer;
  }
  return {
    thesis,
    outlook: parsed.outlook,
    prediction: parsed.prediction,
  };
}

export const app = new Hono();

/** GET /health — liveness and optional dependency flags (no remote calls). */
app.get("/health", (c) => {
  const env = {
    FMP: !!process.env.FMP_API_KEY,
    GEMINI: !!(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY),
    MASSIVE: !!process.env.MASSIVE_API_KEY,
    SERPER: !!process.env.SERPER_API_KEY,
  };
  return c.json({
    ok: true,
    version: "1.0.0",
    dependencies: env,
  }, 200);
});

/** GET /v1/news?ticker=AAPL&limit=20&source=all|fmp|serper — news from FMP and/or Serper (Google News). */
app.get("/v1/news", async (c) => {
  const ticker = c.req.query("ticker")?.trim().toUpperCase();
  if (!ticker || ticker.length > 10) {
    return c.json({ error: "Missing or invalid query: ticker (1–10 chars)" }, 400);
  }
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") ?? "20", 10) || 20));
  const sourceParam = (c.req.query("source") ?? "all").toLowerCase();
  const useFmp = sourceParam === "all" || sourceParam === "fmp";
  const useSerper = sourceParam === "all" || sourceParam === "serper";
  try {
    const [fmpItems, serperItems] = await Promise.all([
      useFmp ? fmpStockNewsItems(ticker, limit) : Promise.resolve([]),
      useSerper ? serperNews(`${ticker} stock news`, Math.min(limit, 20)) : Promise.resolve([]),
    ]);
    type NewsRow = { title: string; text?: string; publishedDate?: string; url?: string; source?: string };
    const fromFmp: NewsRow[] = fmpItems.map((n) => ({ ...n, source: "fmp" }));
    const fromSerper: NewsRow[] = serperItems.map((n) => ({
      title: n.title,
      text: n.snippet,
      publishedDate: n.date,
      url: n.link,
      source: "serper",
    }));
    const seen = new Set<string>();
    const merged: NewsRow[] = [];
    for (const item of [...fromFmp, ...fromSerper]) {
      const key = (item.url ?? item.title).toLowerCase().slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    merged.sort((a, b) => {
      const da = a.publishedDate ?? "";
      const db = b.publishedDate ?? "";
      return db.localeCompare(da);
    });
    const items = merged.slice(0, limit);
    return c.json({ ticker, items, sources: useFmp && useSerper ? ["fmp", "serper"] : useSerper ? ["serper"] : ["fmp"] }, 200);
  } catch (err) {
    console.error("[news] Error for", ticker, err);
    return c.json({ error: "Failed to fetch news" }, 500);
  }
});

/** GET /v1/sentiment?ticker=AAPL — News & Social Sentiment: score -1 (bearish) to 1 (bullish) from scanning news. */
app.get("/v1/sentiment", async (c) => {
  const ticker = c.req.query("ticker")?.trim().toUpperCase();
  if (!ticker || ticker.length > 10) {
    return c.json({ error: "Missing or invalid query: ticker (1–10 chars)" }, 400);
  }
  try {
    const result = await getSentimentScore(ticker);
    if (!result) return c.json({ error: "Could not compute sentiment for ticker" }, 500);
    return c.json(result, 200);
  } catch (err) {
    console.error("[sentiment] Error for", ticker, err);
    return c.json({ error: "Failed to fetch sentiment" }, 500);
  }
});

/** GET /v1/search?q=AAPL+stock+outlook&num=10 — Google search results via Serper (requires SERPER_API_KEY). */
app.get("/v1/search", async (c) => {
  const q = c.req.query("q")?.trim();
  if (!q || q.length > 200) {
    return c.json({ error: "Missing or invalid query: q (1–200 chars)" }, 400);
  }
  const num = Math.min(20, Math.max(1, parseInt(c.req.query("num") ?? "10", 10) || 10));
  try {
    const results = await serperSearch(q, num);
    return c.json({ q, results }, 200);
  } catch (err) {
    console.error("[search] Error", err);
    return c.json({ error: "Search failed (check SERPER_API_KEY)" }, 500);
  }
});

/** GET /v1/quotes?tickers=AAPL,MSFT,GOOGL — batch quotes for portfolio. */
app.get("/v1/quotes", async (c) => {
  const raw = c.req.query("tickers")?.trim();
  if (!raw) return c.json({ error: "Missing query: tickers (comma-separated)" }, 400);
  const tickers = [...new Set(raw.split(",").map((t) => t.trim().toUpperCase()).filter(Boolean))].slice(0, 30);
  if (tickers.length === 0) return c.json({ error: "No valid tickers" }, 400);
  try {
    const quotes = await fmpBatchQuote(tickers);
    return c.json({ quotes }, 200);
  } catch (err) {
    console.error("[quotes] Error", err);
    return c.json({ error: "Failed to fetch quotes" }, 500);
  }
});

/** GET /v1/sectors?date=YYYY-MM-DD — sector performance snapshot (default: today). */
app.get("/v1/sectors", async (c) => {
  const date = c.req.query("date")?.trim() || new Date().toISOString().slice(0, 10);
  try {
    const sectors = await fmpSectorPerformance(date);
    return c.json({ date, sectors }, 200);
  } catch (err) {
    console.error("[sectors] Error", err);
    return c.json({ error: "Failed to fetch sectors" }, 500);
  }
});

/** GET /v1/performance?ticker=AAPL — company history: 1M, 3M, 6M, 12M price returns. */
app.get("/v1/performance", async (c) => {
  const ticker = c.req.query("ticker")?.trim().toUpperCase();
  if (!ticker || ticker.length > 10) {
    return c.json({ error: "Missing or invalid query: ticker (1–10 chars)" }, 400);
  }
  try {
    const periods = await computePricePerformance(ticker);
    return c.json({ ticker, periods }, 200);
  } catch (err) {
    console.error("[performance] Error for", ticker, err);
    return c.json({ error: "Failed to compute performance" }, 500);
  }
});

/** GET /v1/earnings?ticker=AAPL&from=YYYY-MM-DD&to=YYYY-MM-DD — earnings calendar (from/to optional). */
app.get("/v1/earnings", async (c) => {
  const ticker = c.req.query("ticker")?.trim().toUpperCase() || undefined;
  const from = c.req.query("from")?.trim() || undefined;
  const to = c.req.query("to")?.trim() || undefined;
  try {
    const items = await fmpEarningsCalendar({ symbol: ticker, from, to });
    return c.json({ earnings: items, ...(ticker && { ticker }) }, 200);
  } catch (err) {
    console.error("[earnings] Error", err);
    return c.json({ error: "Failed to fetch earnings" }, 500);
  }
});

/** GET /v1/snapshot?ticker=AAPL — company snapshot: profile, market, quality score, technical trend, sentiment. */
app.get("/v1/snapshot", async (c) => {
  const ticker = c.req.query("ticker")?.trim().toUpperCase();
  if (!ticker || ticker.length > 10) {
    return c.json({ error: "Missing or invalid query: ticker (1–10 chars)" }, 400);
  }
  const timeout = 45_000;
  try {
    const [marketData, chained, sentiment] = await withTimeout(
      Promise.all([
        getMarketData(ticker),
        fetchChainedData(ticker),
        getSentiment(ticker),
      ]),
      timeout,
      `Snapshot timed out for ${ticker}`
    );
    return c.json({
      ticker,
      marketData: marketData ?? null,
      profile: chained?.profile ?? null,
      qualityScore: chained?.qualityScore ?? null,
      technicalTrend: chained?.technicalTrend ?? null,
      sentiment: sentiment ?? null,
    }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Snapshot failed";
    console.error("[snapshot] Error", err);
    return c.json({ error: message }, 500);
  }
});

/** POST /v1/compare — compare 2–4 tickers (market, profile, quality score, technical trend, sentiment). */
app.post("/v1/compare", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = CompareRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
  }
  const { tickers } = parsed.data;
  const timeout = 45_000;
  try {
    const items = await Promise.all(
      tickers.map(async (ticker) => {
        const [marketData, chained, sentiment] = await withTimeout(
          Promise.all([
            getMarketData(ticker),
            fetchChainedData(ticker),
            getSentiment(ticker),
          ]),
          timeout,
          `Compare timed out for ${ticker}`
        );
        return {
          ticker,
          marketData: marketData ?? null,
          profile: chained?.profile ?? null,
          qualityScore: chained?.qualityScore ?? null,
          technicalTrend: chained?.technicalTrend ?? null,
          sentiment: sentiment ?? null,
        };
      })
    );
    return c.json({ items }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Compare failed";
    console.error("[compare] Error", err);
    return c.json({ error: message }, 500);
  }
});

app.post("/v1/analyze", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = AnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
  }
  const { ticker } = parsed.data;
  const useSimple = typeof body === "object" && body !== null && "simple" in body && (body as { simple?: boolean }).simple === true;

  console.log("[analyze] Request received:", ticker, "simple:", useSimple);

  const TOOLS_TIMEOUT_MS = 60_000; // 60s for FMP + yahoo + chained (profile, ratios, income, technical)
  try {
    const toolsPromise = Promise.all([
      getMarketData(ticker),
      getSentiment(ticker),
      getRsi(ticker),
      getMovingAverages(ticker),
      fetchChainedData(ticker),
    ]);
    const [marketData, sentiment, rsi, movingAverages, chainedData] = await withTimeout(
      toolsPromise,
      TOOLS_TIMEOUT_MS,
      `Fetching market data timed out after ${TOOLS_TIMEOUT_MS / 1000}s`
    );

    let thesis: string;
    let outlook: AnalyzeResponse["outlook"];
    let prediction: AnalyzeResponse["prediction"];
    let builtResult: Awaited<ReturnType<typeof buildSimpleThesis>> | undefined;
    if (useSimple) {
      console.log("[analyze] Simple mode, building thesis for", ticker);
      const built = await buildSimpleThesis(ticker, {
        marketData: marketData ?? null,
        sentiment: sentiment ?? null,
        rsi: rsi ?? null,
        movingAverages: movingAverages ?? null,
        chained: chainedData ?? null,
      });
      builtResult = built;
      thesis = built.thesis;
      outlook = built.outlook;
      prediction = built.prediction;
    } else {
      console.log("[analyze] Supervisor mode for ticker:", ticker);
      const result = await withTimeout(
        supervisorApp.invoke({
          messages: [
            new HumanMessage(
              `Analyze stock ticker ${ticker} and produce an investment thesis. Include price, volume, P/E, news sentiment, RSI, moving averages, and a brief conclusion (bullish/neutral/bearish).`
            ),
          ],
        }) as Promise<{ messages?: Array<{ content?: string | Array<{ type?: string; text?: string }> }> }>,
        ANALYZE_TIMEOUT_MS,
        `Analysis timed out after ${ANALYZE_TIMEOUT_MS / 1000}s`
      );
      console.log("[analyze] Supervisor done, building response for", ticker);
      const messages = result?.messages ?? [];
      const lastMsg = messages[messages.length - 1];
      const content = lastMsg?.content;
      thesis =
        typeof content === "string"
          ? content
          : Array.isArray(content)
            ? content.map((p: { type?: string; text?: string }) => (p.type === "text" ? p.text : "")).join("")
            : "";
      thesis = thesis.trim() || "Analysis could not be produced.";
      outlook = undefined;
      prediction = undefined;
    }

    const summary = thesis.slice(0, 300) + (thesis.length > 300 ? "..." : "");
    const profile = chainedData?.profile;
    const companySnippet =
      profile && (profile.companyName || profile.description || profile.logoUrl || profile.homepageUrl)
        ? {
            ...(profile.companyName && { name: profile.companyName }),
            ...(profile.description && { description: profile.description }),
            ...(profile.logoUrl && { logoUrl: profile.logoUrl }),
            ...(profile.homepageUrl && { homepageUrl: profile.homepageUrl }),
          }
        : undefined;
    const response: AnalyzeResponse = {
      ticker,
      thesis,
      summary: summary || undefined,
      outlook,
      prediction,
      ...(companySnippet && Object.keys(companySnippet).length > 0 && { company: companySnippet }),
      ...(builtResult?.requiredFromResearcher && { requiredFromResearcher: builtResult.requiredFromResearcher }),
      ...(builtResult?.requiredFromAnalyst && { requiredFromAnalyst: builtResult.requiredFromAnalyst }),
      dataUsed: {
        ...(marketData && { marketData }),
        ...(sentiment && { sentiment }),
        ...(rsi && { rsi }),
        ...(movingAverages && { movingAverages }),
        ...(profile && { profile }),
        ...(chainedData?.qualityScore && { qualityScore: chainedData.qualityScore }),
        ...(chainedData?.technicalTrend && { technicalTrend: chainedData.technicalTrend }),
      },
    };

    const validated = AnalyzeResponseSchema.safeParse(response);
    if (!validated.success) {
      return c.json({ ticker, thesis, summary: response.summary }, 200);
    }
    return c.json(validated.data, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Analysis failed";
    console.error("Analyze error:", err);
    const isTimeout = message.includes("timed out");
    return c.json(
      { error: isTimeout ? message : "Analysis failed" },
      isTimeout ? 504 : 500
    );
  }
});

/** Batch analyze multiple tickers for market view / watchlist (simple mode only, parallel with limit). */
const BATCH_CONCURRENCY = 3;
const BATCH_TOOLS_TIMEOUT_MS = 60_000;
const BATCH_LLM_TIMEOUT_MS = 90_000;

app.post("/v1/views/analyze", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = BatchAnalyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
  }
  const { tickers } = parsed.data;
  console.log("[views/analyze] Request received, tickers:", tickers.join(", "));

  async function analyzeOne(ticker: string): Promise<AnalyzeResponse | { ticker: string; error: string }> {
    try {
      const toolsPromise = Promise.all([
        getMarketData(ticker),
        getSentiment(ticker),
        getRsi(ticker),
        getMovingAverages(ticker),
        fetchChainedData(ticker),
      ]);
      const [marketData, sentiment, rsi, movingAverages, chainedData] = await withTimeout(
        toolsPromise,
        BATCH_TOOLS_TIMEOUT_MS,
        `Fetch timed out for ${ticker}`
      );
      const built = await withTimeout(
        buildSimpleThesis(ticker, {
          marketData: marketData ?? null,
          sentiment: sentiment ?? null,
          rsi: rsi ?? null,
          movingAverages: movingAverages ?? null,
          chained: chainedData ?? null,
        }),
        BATCH_LLM_TIMEOUT_MS,
        `Analysis timed out for ${ticker}`
      );
      const thesis = built.thesis;
      const summary = thesis.slice(0, 300) + (thesis.length > 300 ? "..." : "");
      const profile = chainedData?.profile;
      const companySnippet =
        profile && (profile.companyName || profile.description || profile.logoUrl || profile.homepageUrl)
          ? {
              ...(profile.companyName && { name: profile.companyName }),
              ...(profile.description && { description: profile.description }),
              ...(profile.logoUrl && { logoUrl: profile.logoUrl }),
              ...(profile.homepageUrl && { homepageUrl: profile.homepageUrl }),
            }
          : undefined;
      const response: AnalyzeResponse = {
        ticker,
        thesis,
        summary: summary || undefined,
        outlook: built.outlook,
        prediction: built.prediction,
        ...(companySnippet && Object.keys(companySnippet).length > 0 && { company: companySnippet }),
        ...(built.requiredFromResearcher && { requiredFromResearcher: built.requiredFromResearcher }),
        ...(built.requiredFromAnalyst && { requiredFromAnalyst: built.requiredFromAnalyst }),
        dataUsed: {
          ...(marketData && { marketData }),
          ...(sentiment && { sentiment }),
          ...(rsi && { rsi }),
          ...(movingAverages && { movingAverages }),
          ...(profile && { profile }),
          ...(chainedData?.qualityScore && { qualityScore: chainedData.qualityScore }),
          ...(chainedData?.technicalTrend && { technicalTrend: chainedData.technicalTrend }),
        },
      };
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Analysis failed";
      console.error("[views/analyze] Error for", ticker, err);
      return { ticker, error: message };
    }
  }

  const results: AnalyzeResponse[] = [];
  for (let i = 0; i < tickers.length; i += BATCH_CONCURRENCY) {
    const chunk = tickers.slice(i, i + BATCH_CONCURRENCY);
    const chunkResults = await Promise.all(chunk.map(analyzeOne));
    for (const r of chunkResults) {
      if ("error" in r) {
        results.push({
          ticker: r.ticker,
          thesis: NEED_MORE_DATA_MESSAGE.replace("this information", "the data listed below"),
          error: r.error,
          requiredFromResearcher: [...REQUIRED_FROM_RESEARCHER],
          requiredFromAnalyst: [...REQUIRED_FROM_ANALYST],
          dataUsed: undefined,
        });
      } else {
        results.push(r);
      }
    }
  }
  return c.json({ results }, 200);
});
