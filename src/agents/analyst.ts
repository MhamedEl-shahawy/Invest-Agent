import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { llm } from "./llm.js";
import { getRsiTool, getMovingAveragesTool } from "../tools/technical.js";
import { getMarketDataTool } from "../tools/getPrice.js";

const ANALYST_PROMPT = `You are a technical Analyst agent. Your job is to compute and interpret RSI and moving averages for a given stock ticker.
Use get_rsi for the 14-period RSI (overbought > 70, oversold < 30). Use get_moving_averages for 50-day and 200-day MAs and current price.
You may use get_market_data for price/volume context. Interpret what the technicals suggest (bullish/bearish, momentum, support/resistance).`;

/** Analyst agent: RSI, moving averages, optional market data. */
export const analystAgent = createReactAgent({
  llm,
  tools: [getRsiTool, getMovingAveragesTool, getMarketDataTool],
  name: "analyst",
  prompt: ANALYST_PROMPT,
});
