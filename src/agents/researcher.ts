import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { llm } from "./llm.js";
import { getMarketDataTool } from "../tools/getPrice.js";
import { getSentimentTool } from "../tools/getSentiment.js";
import { getCompanyAnalysisTool } from "../tools/chainedData.js";

const RESEARCHER_PROMPT = `You are a financial Researcher agent. Your job is to gather real-time market data, company fundamentals, and news sentiment for a given stock ticker.
Use get_market_data to fetch price, volume, and P/E. Use get_company_analysis to get profile (sector, industry, market cap), quality score (0-100), and 52-week technical trend. Use get_sentiment to get recent news sentiment (1-10).
Always use the tools when asked to analyze a ticker. Summarize the data clearly; do not make up numbers.`;

/** Researcher agent: price, P/E, company analysis (profile + quality score + 52w trend), news sentiment. */
export const researcherAgent = createReactAgent({
  llm,
  tools: [getMarketDataTool, getCompanyAnalysisTool, getSentimentTool],
  name: "researcher",
  prompt: RESEARCHER_PROMPT,
});
