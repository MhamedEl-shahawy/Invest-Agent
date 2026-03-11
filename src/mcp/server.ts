/**
 * MCP Server: exposes get_market_data, get_sentiment, get_rsi, get_moving_averages
 * so other AIs (e.g. Claude) can call these tools. Reuses tool implementations from src/tools.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { getMarketData } from "../tools/getPrice.js";
import { getSentiment, getSentimentScore } from "../tools/getSentiment.js";
import { getRsi, getMovingAverages } from "../tools/technical.js";
import { fetchChainedData } from "../tools/chain.js";

export function createMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: "invest-agent-api",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.tool(
    "get_market_data",
    "Get real-time price, volume, and P/E ratio for a stock ticker.",
    { ticker: z.string().describe("Stock ticker symbol (e.g. AAPL, MSFT)") },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            (await getMarketData(args.ticker)) ?? { error: "No market data found" }
          ),
        },
      ],
    })
  );

  server.tool(
    "get_sentiment",
    "Fetch recent news for a stock and return a sentiment score from 1 (bearish) to 10 (bullish).",
    { ticker: z.string().describe("Stock ticker symbol (e.g. AAPL, MSFT)") },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            (await getSentiment(args.ticker)) ?? { error: "Could not compute sentiment" }
          ),
        },
      ],
    })
  );

  server.tool(
    "get_rsi",
    "Compute 14-period RSI (Relative Strength Index) for a stock. RSI > 70 overbought, < 30 oversold.",
    {
      ticker: z.string().describe("Stock ticker symbol"),
      period: z.number().optional().default(14).describe("RSI period (default 14)"),
    },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            (await getRsi(args.ticker, args.period ?? 14)) ?? { error: "Could not compute RSI" }
          ),
        },
      ],
    })
  );

  server.tool(
    "get_moving_averages",
    "Get 50-day and 200-day moving averages and current price for a stock.",
    { ticker: z.string().describe("Stock ticker symbol") },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            (await getMovingAverages(args.ticker)) ?? {
              error: "Could not compute moving averages",
            }
          ),
        },
      ],
    })
  );

  server.tool(
    "get_sentiment_score",
    "News & social sentiment: score from -1 (bearish) to 1 (bullish), with label and source count. Uses FMP + optional Serper.",
    { ticker: z.string().describe("Stock ticker symbol") },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            (await getSentimentScore(args.ticker)) ?? { error: "Could not compute sentiment score" }
          ),
        },
      ],
    })
  );

  server.tool(
    "get_company_analysis",
    "Company profile (sector, industry, market cap), quality score (0-100), and 52-week technical trend for a ticker.",
    { ticker: z.string().describe("Stock ticker symbol") },
    async (args) => ({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            await fetchChainedData(args.ticker)
          ),
        },
      ],
    })
  );

  return server;
}

/** Run MCP server over stdio (for CLI/IDE). */
export async function runMcpStdio(): Promise<void> {
  await import("dotenv/config");
  const key = process.env.FMP_API_KEY ?? process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("FMP_API_KEY or GEMINI_API_KEY must be set");
    process.exit(1);
  }
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("MCP server running on stdio");
}
