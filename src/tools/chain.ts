/**
 * Chained FMP data for analyze: profile (sector), quality score (ratios + income), technical trend (quote + historical).
 * Mirrors: profile → sector; ratios + income → quality score; quote + historical → 52w trend; news → sentiment; synthesize.
 */

import {
  fmpProfile,
  fmpRatios,
  fmpIncomeStatement,
  fmpQuote,
  fmpHistorical,
} from "./finance.js";
import { fetchMassiveTickerOverview } from "./massive.js";
import type { ProfileResult, QualityScoreResult, TechnicalTrendResult } from "../schemas/index.js";

const TRADING_DAYS_52W = 255;

/** Fetch company profile (FMP + optional Massive rich content) and normalize to ProfileResult. */
export async function fetchProfile(ticker: string): Promise<ProfileResult | null> {
  const [raw, massive] = await Promise.all([
    fmpProfile(ticker),
    fetchMassiveTickerOverview(ticker),
  ]);
  if (!raw || typeof raw !== "object") return null;
  const sector = [raw.sector, (raw as Record<string, unknown>).sectorName].find((s) => typeof s === "string") as string | undefined;
  const industry = [raw.industry, (raw as Record<string, unknown>).industryName].find((s) => typeof s === "string") as string | undefined;
  let marketCap: number | undefined;
  const mc = raw.mktCap ?? (raw as Record<string, unknown>).marketCap ?? massive?.marketCap;
  if (typeof mc === "number" && !Number.isNaN(mc)) marketCap = mc;
  if (typeof mc === "string" && /^\d+$/.test(mc)) marketCap = Number(mc);
  const companyName = typeof raw.companyName === "string" ? raw.companyName : massive?.name;
  const description = typeof raw.description === "string" ? raw.description : massive?.description;
  return {
    ticker: ticker.toUpperCase(),
    sector,
    industry,
    companyName,
    marketCap,
    description,
    logoUrl: massive?.logoUrl,
    iconUrl: massive?.iconUrl,
    homepageUrl: massive?.homepageUrl,
    address: massive?.address,
    totalEmployees: massive?.totalEmployees,
    sicDescription: massive?.sicDescription,
  };
}

/**
 * Compute Quality Score 0–100 from ratios and income statement.
 * Sector-aware: Tech/Financial may weight ratios differently (e.g. Financial: leverage; Tech: margin/ROE).
 */
export function computeQualityScore(
  ticker: string,
  profile: ProfileResult | null,
  ratios: Record<string, unknown>[] | null,
  income: Record<string, unknown>[] | null
): QualityScoreResult | null {
  const latestRatio = Array.isArray(ratios) && ratios.length > 0 ? ratios[0] : null;
  const latestIncome = Array.isArray(income) && income.length > 0 ? income[0] : null;
  if (!latestRatio && !latestIncome) return null;

  const sector = profile?.sector?.toUpperCase() ?? "";
  const isFinancial = /FINANCIAL|BANK|INSURANCE|REIT/.test(sector);
  const isTech = /TECH|SOFTWARE|IT/.test(sector);

  const num = (r: Record<string, unknown>, key: string): number | null => {
    const v = r[key];
    if (typeof v === "number" && !Number.isNaN(v)) return v;
    if (typeof v === "string" && v !== "") return Number(v);
    return null;
  };

  let score = 50; // base
  const parts: string[] = [];

  // ROE (0–30% → good; negative bad)
  const roe = num(latestRatio as Record<string, unknown>, "returnOnEquity") ?? num(latestRatio as Record<string, unknown>, "roe");
  if (roe != null) {
    if (roe > 0.2) score += 15;
    else if (roe > 0.1) score += 10;
    else if (roe > 0) score += 5;
    else score -= 10;
    parts.push(`ROE ${(roe * 100).toFixed(1)}%`);
  }

  // Debt-to-equity (lower better for non-financial)
  const de = num(latestRatio as Record<string, unknown>, "debtEquityRatio") ?? num(latestRatio as Record<string, unknown>, "debtToEquity");
  if (de != null && !isFinancial) {
    if (de < 0.5) score += 5;
    else if (de > 2) score -= 10;
    parts.push(`D/E ${de.toFixed(2)}`);
  }

  // Current ratio (liquidity)
  const cr = num(latestRatio as Record<string, unknown>, "currentRatio");
  if (cr != null) {
    if (cr >= 1.5) score += 5;
    else if (cr < 1) score -= 5;
    parts.push(`Current ${cr.toFixed(2)}`);
  }

  // Net margin from income
  const revenue = num(latestIncome as Record<string, unknown>, "revenue");
  const netIncome = num(latestIncome as Record<string, unknown>, "netIncome");
  if (revenue != null && revenue > 0 && netIncome != null) {
    const margin = netIncome / revenue;
    if (margin > 0.2) score += 10;
    else if (margin > 0.1) score += 5;
    else if (margin < 0) score -= 10;
    parts.push(`Margin ${(margin * 100).toFixed(1)}%`);
  }

  // P/E sanity (avoid extreme overvaluation)
  const pe = num(latestRatio as Record<string, unknown>, "priceEarningsRatio") ?? num(latestRatio as Record<string, unknown>, "peRatio");
  if (pe != null && !isFinancial) {
    if (pe > 0 && pe < 30) score += 5;
    else if (pe > 60) score -= 5;
  }

  const clamped = Math.round(Math.min(100, Math.max(0, score)));
  return {
    ticker: ticker.toUpperCase(),
    score: clamped,
    sector: profile?.sector,
    summary: parts.length ? parts.join(", ") : undefined,
  };
}

/** Technical trend: 52-week high/low from quote or historical, and whether near 52w high. */
export async function computeTechnicalTrend(ticker: string): Promise<TechnicalTrendResult | null> {
  const quote = await fmpQuote(ticker);
  const historical = await fmpHistorical(ticker, TRADING_DAYS_52W);
  if (!quote && historical.length === 0) return null;

  let currentPrice: number;
  let high52Week: number | undefined;
  let low52Week: number | undefined;

  if (quote && typeof quote.price === "number") {
    currentPrice = quote.price;
    if (typeof quote.yearHigh === "number") high52Week = quote.yearHigh;
    if (typeof quote.yearLow === "number") low52Week = quote.yearLow;
  } else if (historical.length > 0) {
    const closes = historical.map((d) => d.close).filter((c) => c > 0);
    if (closes.length === 0) return null;
    currentPrice = closes[closes.length - 1]!;
    high52Week = Math.max(...closes);
    low52Week = Math.min(...closes);
  } else {
    return null;
  }

  if (high52Week == null && historical.length > 0) {
    high52Week = Math.max(...historical.map((d) => d.high ?? d.close).filter((h) => h > 0));
  }
  if (low52Week == null && historical.length > 0) {
    low52Week = Math.min(...historical.map((d) => d.low ?? d.close).filter((l) => l > 0));
  }

  let near52WeekHigh = false;
  let trend = "neutral";
  if (high52Week != null && high52Week > 0) {
    const pctFromHigh = (currentPrice - high52Week) / high52Week;
    near52WeekHigh = pctFromHigh >= -0.02; // within 2% of 52w high
    if (pctFromHigh >= -0.02) trend = "near_52w_high";
    else if (low52Week != null && low52Week > 0) {
      const pctFromLow = (currentPrice - low52Week) / low52Week;
      if (pctFromLow <= 0.05) trend = "near_52w_low";
      else trend = "mid_range";
    }
  }

  return {
    ticker: ticker.toUpperCase(),
    currentPrice,
    high52Week,
    low52Week,
    near52WeekHigh,
    trend,
  };
}

/**
 * Fetch all chained inputs for one ticker: profile, ratios, income, then quality score + technical trend.
 * Returns normalized profile, quality score, and technical trend for use in synthesis.
 */
export async function fetchChainedData(ticker: string): Promise<{
  profile: ProfileResult | null;
  qualityScore: QualityScoreResult | null;
  technicalTrend: TechnicalTrendResult | null;
}> {
  const upper = ticker.toUpperCase();
  const [profile, ratios, income] = await Promise.all([
    fetchProfile(upper),
    fmpRatios(upper),
    fmpIncomeStatement(upper),
  ]);
  const qualityScore = computeQualityScore(upper, profile, ratios, income);
  const technicalTrend = await computeTechnicalTrend(upper);
  return { profile: profile ?? null, qualityScore: qualityScore ?? null, technicalTrend: technicalTrend ?? null };
}
