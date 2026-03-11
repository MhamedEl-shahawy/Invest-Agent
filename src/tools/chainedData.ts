/**
 * get_company_analysis(ticker): Profile, quality score (0-100), and 52-week technical trend.
 * Used by Researcher agent so the supervisor gets fundamentals + technicals in one call.
 */

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { fetchChainedData } from "./chain.js";

function formatChainedSummary(
  ticker: string,
  data: Awaited<ReturnType<typeof fetchChainedData>>
): string {
  const parts: string[] = [];
  if (data.profile) {
    const p = data.profile;
    parts.push(
      `Profile: ${p.companyName ?? ticker}; Sector: ${p.sector ?? "N/A"}; Industry: ${p.industry ?? "N/A"}; Market cap: ${p.marketCap != null ? `${(p.marketCap / 1e9).toFixed(2)}B` : "N/A"}.`
    );
  }
  if (data.qualityScore) {
    const q = data.qualityScore;
    parts.push(`Quality Score: ${q.score}/100${q.summary ? ` (${q.summary})` : ""}.`);
  }
  if (data.technicalTrend) {
    const t = data.technicalTrend;
    const near = t.near52WeekHigh ? "; near 52-week high" : "";
    parts.push(
      `Technical: price $${t.currentPrice}; 52w high: ${t.high52Week ?? "N/A"}, 52w low: ${t.low52Week ?? "N/A"}${near}; trend: ${t.trend ?? "N/A"}.`
    );
  }
  return parts.length ? parts.join(" ") : "No chained data available.";
}

/** LangChain tool: company profile, quality score, and 52-week technical trend. */
export const getCompanyAnalysisTool = tool(
  async (input) => {
    const data = await fetchChainedData(input.ticker);
    const summary = formatChainedSummary(input.ticker, data);
    return { ticker: input.ticker, summary, ...data };
  },
  {
    name: "get_company_analysis",
    description:
      "Get company profile (sector, industry, market cap), quality score (0-100 from financials), and 52-week technical trend (price vs high/low, trend). Use for fundamentals and technical context.",
    schema: z.object({
      ticker: z.string().describe("Stock ticker symbol (e.g. AAPL, MSFT)"),
    }),
  }
);
