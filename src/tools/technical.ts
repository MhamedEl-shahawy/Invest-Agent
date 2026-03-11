/**
 * RSI (14-period Wilder) and Moving Averages from yahoo-finance2 historical data.
 * Used by Analyst agent and optionally MCP.
 */

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { RsiSchema, MovingAveragesSchema, type RsiResult, type MovingAveragesResult } from "../schemas/index.js";
import { fmpHistorical, yahooQuote } from "./finance.js";

const TickerSchema = z.object({
  ticker: z.string().min(1).max(10).transform((s) => s.toUpperCase()),
});

/** Wilder smoothing: avg = (prev * (period-1) + current) / period */
function wilderAvg(prev: number, current: number, period: number): number {
  return (prev * (period - 1) + current) / period;
}

/** Compute RSI (14-period) from closing prices. */
function computeRsi(closes: number[], period = 14): number | null {
  if (closes.length < period + 1) return null;
  let avgGain = 0,
    avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    if (diff > 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    avgGain = wilderAvg(avgGain, diff > 0 ? diff : 0, period);
    avgLoss = wilderAvg(avgLoss, diff < 0 ? -diff : 0, period);
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

export async function getRsi(ticker: string, period = 14): Promise<RsiResult | null> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success) return null;
  const history = await fmpHistorical(parsed.data.ticker, 60);
  const closes = history
    .map((d) => d.close)
    .filter((c) => Number.isFinite(c))
    .reverse();
  const rsi = computeRsi(closes, period);
  if (rsi == null) return null;
  const out: RsiResult = { ticker: parsed.data.ticker, rsi: Math.round(rsi * 100) / 100, period };
  return RsiSchema.safeParse(out).success ? out : null;
}

export async function getMovingAverages(ticker: string): Promise<MovingAveragesResult | null> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success) return null;
  const [quote, history] = await Promise.all([
    yahooQuote(parsed.data.ticker),
    fmpHistorical(parsed.data.ticker, 255),
  ]);
  const historyAsc = [...history].reverse();
  const currentPrice =
    quote && typeof (quote.regularMarketPrice ?? quote.regularMarketOpen) === "number"
      ? Number(quote.regularMarketPrice ?? quote.regularMarketOpen)
      : historyAsc.length > 0
        ? historyAsc[historyAsc.length - 1]!.close
        : 0;
  const closes = historyAsc.map((d) => d.close);
  const ma50 =
    closes.length >= 50
      ? closes.slice(-50).reduce((a, b) => a + b, 0) / 50
      : null;
  const ma200 =
    closes.length >= 200
      ? closes.slice(-200).reduce((a, b) => a + b, 0) / 200
      : null;
  const out: MovingAveragesResult = {
    ticker: parsed.data.ticker,
    ma50: ma50 != null ? Math.round(ma50 * 100) / 100 : null,
    ma200: ma200 != null ? Math.round(ma200 * 100) / 100 : null,
    currentPrice: Math.round(currentPrice * 100) / 100,
  };
  return MovingAveragesSchema.safeParse(out).success ? out : null;
}

/** LangChain tool for get_rsi. */
export const getRsiTool = tool(
  async (input) => {
    const out = await getRsi(input.ticker, input.period ?? 14);
    return out ?? { error: "Could not compute RSI for ticker" };
  },
  {
    name: "get_rsi",
    description: "Compute 14-period RSI (Relative Strength Index) for a stock. RSI > 70 overbought, < 30 oversold.",
    schema: z.object({
      ticker: z.string().describe("Stock ticker symbol"),
      period: z.number().optional().default(14).describe("RSI period (default 14)"),
    }),
  }
);

/** LangChain tool for get_moving_averages. */
export const getMovingAveragesTool = tool(
  async (input) => {
    const out = await getMovingAverages(input.ticker);
    return out ?? { error: "Could not compute moving averages for ticker" };
  },
  {
    name: "get_moving_averages",
    description: "Get 50-day and 200-day moving averages and current price for a stock.",
    schema: z.object({
      ticker: z.string().describe("Stock ticker symbol"),
    }),
  }
);
