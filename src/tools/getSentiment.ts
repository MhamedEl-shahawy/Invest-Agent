/**
 * get_sentiment(ticker): Fetches recent news from FMP and returns sentiment score 1-10.
 * getSentimentScore(ticker): Same pipeline, returns News & Social Sentiment score -1 to 1
 * with label, sourceCount, and sources description. Used by GET /v1/sentiment.
 */

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { SentimentSchema, SentimentScoreSchema, type SentimentResult, type SentimentScoreResult } from "../schemas/index.js";
import { fmpStockNews } from "./finance.js";
import { serperNews } from "./serper.js";

const TickerSchema = z.object({
  ticker: z.string().min(1).max(10).transform((s) => s.toUpperCase()),
});

/** Simple heuristic: positive/negative word counts -> score 1-10. */
function scoreSentimentFromText(text: string): number {
  const lower = text.toLowerCase();
  const positive = ["surge", "growth", "beat", "rise", "gain", "bull", "upgrade", "strong", "record", "profit", "soar", "rally", "outperform"];
  const negative = ["fall", "drop", "miss", "cut", "bear", "downgrade", "weak", "loss", "plunge", "decline", "underperform", "layoff", "risk"];
  let pos = 0,
    neg = 0;
  for (const w of positive) if (lower.includes(w)) pos++;
  for (const w of negative) if (lower.includes(w)) neg++;
  const total = pos + neg || 1;
  const raw = 5 + (pos - neg) * (4 / total);
  const clamped = Math.max(1, Math.min(10, Math.round(raw)));
  return clamped;
}

/** Implementation used by both LangChain and MCP. */
export async function getSentiment(ticker: string): Promise<SentimentResult | null> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success) return null;
  const news = await fmpStockNews(parsed.data.ticker, 15);
  const texts = news.map((n) => [n.title, n.text].filter(Boolean).join(" ")).filter(Boolean);
  if (texts.length === 0) {
    const result = SentimentSchema.safeParse({
      ticker: parsed.data.ticker,
      score: 5,
      summary: "No recent news found.",
    });
    return result.success ? result.data : null;
  }
  const scores = texts.map(scoreSentimentFromText);
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const score = Math.max(1, Math.min(10, Math.round(avg)));
  const summary = news.slice(0, 3).map((n) => n.title).filter(Boolean).join(" | ") || undefined;
  const out: SentimentResult = { ticker: parsed.data.ticker, score, summary };
  return SentimentSchema.safeParse(out).success ? out : null;
}

/** Convert 1–10 score to -1..1 (5.5 -> 0). */
function toNormalizedScore(score1to10: number): number {
  const n = (score1to10 - 5.5) / 4.5;
  return Math.max(-1, Math.min(1, Math.round(n * 100) / 100));
}

/** Label from -1..1 score. */
function scoreToLabel(score: number): "bearish" | "neutral" | "bullish" {
  if (score < -0.33) return "bearish";
  if (score > 0.33) return "bullish";
  return "neutral";
}

/**
 * News & Social Sentiment: score -1 to 1 by scanning recent news (FMP + optional Serper Google News).
 * Returns label, sourceCount, and optional summary for GET /v1/sentiment.
 */
export async function getSentimentScore(ticker: string): Promise<SentimentScoreResult | null> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success) return null;
  const t = parsed.data.ticker;
  const [fmpNews, serperItems] = await Promise.all([
    fmpStockNews(t, 50),
    serperNews(`${t} stock news`, 20),
  ]);
  const fmpTexts = fmpNews.map((n) => [n.title, n.text].filter(Boolean).join(" ")).filter(Boolean);
  const serperTexts = serperItems.map((n) => [n.title, n.snippet].filter(Boolean).join(" ")).filter(Boolean);
  const texts = [...fmpTexts, ...serperTexts];
  const sourceCount = texts.length;
  const sourcesList = ["FMP (Reuters, Bloomberg, etc.)"];
  if (serperItems.length > 0) sourcesList.push("Google News (Serper)");
  const sourcesDesc = `news (${sourcesList.join("; ")})`;
  if (texts.length === 0) {
    const out: SentimentScoreResult = {
      ticker: t,
      score: 0,
      label: "neutral",
      summary: "No recent news found.",
      sourceCount: 0,
      sources: sourcesDesc,
    };
    return SentimentScoreSchema.safeParse(out).success ? out : null;
  }
  const scores = texts.map(scoreSentimentFromText);
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const scoreNorm = toNormalizedScore(avg);
  const summary =
    [...fmpNews.slice(0, 2).map((n) => n.title), ...serperItems.slice(0, 1).map((n) => n.title)]
      .filter(Boolean)
      .join(" | ") || undefined;
  const out: SentimentScoreResult = {
    ticker: t,
    score: scoreNorm,
    label: scoreToLabel(scoreNorm),
    summary,
    sourceCount,
    sources: sourcesDesc,
  };
  return SentimentScoreSchema.safeParse(out).success ? out : null;
}

/** LangChain tool for get_sentiment. */
export const getSentimentTool = tool(
  async (input) => {
    const out = await getSentiment(input.ticker);
    return out ?? { error: "Could not compute sentiment for ticker" };
  },
  {
    name: "get_sentiment",
    description: "Fetch recent news for a stock and return a sentiment score from 1 (bearish) to 10 (bullish).",
    schema: z.object({
      ticker: z.string().describe("Stock ticker symbol (e.g. AAPL, MSFT)"),
    }),
  }
);
