import { createSupervisor } from "@langchain/langgraph-supervisor";
import { llm } from "./llm.js";
import { researcherAgent } from "./researcher.js";
import { analystAgent } from "./analyst.js";

const SUPERVISOR_PROMPT = `You are a team supervisor for a financial analysis team. You have two experts:
- researcher: use for real-time price, volume, P/E, company profile (sector, industry, market cap), quality score (0-100), 52-week technical trend, and news sentiment. Delegate to researcher first for fundamentals and sentiment.
- analyst: use for RSI, moving averages, and technical interpretation (overbought/oversold, MA crossovers). Delegate to analyst for momentum and indicator details.

When asked to analyze a stock ticker or produce an investment thesis:
1. Delegate to the researcher to gather price, P/E, company analysis (profile + quality score + 52w trend), and sentiment.
2. Delegate to the analyst to get RSI and moving averages and their interpretation.
3. Combine both findings into a concise investment thesis: summary, key metrics, quality score, technical view (52w + RSI/MAs), sentiment, and a brief conclusion (bullish/neutral/bearish). End with: This is not investment advice.`;

/** Compiled supervisor graph: routes to Researcher and Analyst, combines into thesis. */
export const supervisorGraph = createSupervisor({
  agents: [researcherAgent, analystAgent],
  llm,
  prompt: SUPERVISOR_PROMPT,
});

export const supervisorApp = supervisorGraph.compile();
