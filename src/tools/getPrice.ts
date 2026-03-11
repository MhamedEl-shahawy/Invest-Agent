/**
 * get_market_data(ticker): Returns price, volume, and P/E.
 * Validated with Zod; used by Researcher agent and MCP.
 */

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { MarketDataSchema, type MarketData } from "../schemas/index.js";
import { fetchMarketData } from "./finance.js";

const TickerSchema = z.object({
  ticker: z.string().min(1).max(10).transform((s) => s.toUpperCase()),
});

/** Implementation used by both LangChain and MCP. */
export async function getMarketData(ticker: string): Promise<MarketData | null> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success) return null;
  const data = await fetchMarketData(parsed.data.ticker);
  if (!data) return null;
  const result = MarketDataSchema.safeParse(data);
  return result.success ? result.data : null;
}

/** LangChain tool for get_market_data. */
export const getMarketDataTool = tool(
  async (input) => {
    const out = await getMarketData(input.ticker);
    return out ?? { error: "No market data found for ticker" };
  },
  {
    name: "get_market_data",
    description: "Get real-time price, volume, and P/E ratio for a stock ticker.",
    schema: z.object({
      ticker: z.string().describe("Stock ticker symbol (e.g. AAPL, MSFT)"),
    }),
  }
);
