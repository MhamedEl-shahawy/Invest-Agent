import { z } from "zod";

/** Ticker symbol: 1-10 chars (e.g. AAPL, MSFT) */
export const TickerSchema = z.object({
  ticker: z.string().min(1).max(10).transform((s) => s.toUpperCase()),
});

export type TickerInput = z.infer<typeof TickerSchema>;

/** Market data returned by get_market_data */
export const MarketDataSchema = z.object({
  ticker: z.string(),
  price: z.number(),
  volume: z.number(),
  pe: z.number().nullable(),
  high: z.number().optional(),
  low: z.number().optional(),
  change: z.number().optional(),
  changePercent: z.number().optional(),
});

export type MarketData = z.infer<typeof MarketDataSchema>;

/** Sentiment result from get_sentiment */
export const SentimentSchema = z.object({
  ticker: z.string(),
  score: z.number().min(1).max(10),
  summary: z.string().optional(),
});

export type SentimentResult = z.infer<typeof SentimentSchema>;

/** News & Social Sentiment API: score -1 (bearish) to 1 (bullish), from scanning news/sources. */
export const SentimentScoreSchema = z.object({
  ticker: z.string(),
  score: z.number().min(-1).max(1),
  label: z.enum(["bearish", "neutral", "bullish"]).optional(),
  summary: z.string().optional(),
  sourceCount: z.number().int().min(0).optional(),
  sources: z.string().optional(),
});
export type SentimentScoreResult = z.infer<typeof SentimentScoreSchema>;

/** RSI result */
export const RsiSchema = z.object({
  ticker: z.string(),
  rsi: z.number().min(0).max(100),
  period: z.number(),
});

export type RsiResult = z.infer<typeof RsiSchema>;

/** Moving averages */
export const MovingAveragesSchema = z.object({
  ticker: z.string(),
  ma50: z.number().nullable(),
  ma200: z.number().nullable(),
  currentPrice: z.number(),
});

export type MovingAveragesResult = z.infer<typeof MovingAveragesSchema>;

/** Company profile (sector, industry, market cap, etc.) — FMP + optional Massive rich content */
export const ProfileSchema = z.object({
  ticker: z.string(),
  sector: z.string().optional(),
  industry: z.string().optional(),
  companyName: z.string().optional(),
  marketCap: z.number().optional(),
  description: z.string().optional(),
  // Massive rich content (when MASSIVE_API_KEY is set)
  logoUrl: z.string().url().optional(),
  iconUrl: z.string().url().optional(),
  homepageUrl: z.string().url().optional(),
  address: z.object({
    address1: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    postal_code: z.string().optional(),
  }).optional(),
  totalEmployees: z.number().optional(),
  sicDescription: z.string().optional(),
});

export type ProfileResult = z.infer<typeof ProfileSchema>;

/** Quality score 0–100 from ratios + income (sector-aware) */
export const QualityScoreSchema = z.object({
  ticker: z.string(),
  score: z.number().min(0).max(100),
  sector: z.string().optional(),
  summary: z.string().optional(),
});

export type QualityScoreResult = z.infer<typeof QualityScoreSchema>;

/** Technical trend: 52w high, trend label */
export const TechnicalTrendSchema = z.object({
  ticker: z.string(),
  currentPrice: z.number(),
  high52Week: z.number().optional(),
  low52Week: z.number().optional(),
  near52WeekHigh: z.boolean().optional(),
  trend: z.string().optional(),
});

export type TechnicalTrendResult = z.infer<typeof TechnicalTrendSchema>;

/** POST /v1/analyze request body */
export const AnalyzeRequestSchema = z.object({
  ticker: z.string().min(1).max(10).transform((s) => s.toUpperCase()),
});

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;

/** AI outlook for a ticker */
export const OutlookSchema = z.enum(["BULLISH", "NEUTRAL", "BEARISH"]);
export type Outlook = z.infer<typeof OutlookSchema>;

/** Optional company snippet for UI (name, description, logo, homepage from profile/Massive). */
export const CompanySnippetSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  logoUrl: z.string().url().optional(),
  homepageUrl: z.string().url().optional(),
});
export type CompanySnippet = z.infer<typeof CompanySnippetSchema>;

/** When data is missing, API can return these so the UI can show "Required from researcher/analyst". */
export const REQUIRED_FROM_RESEARCHER = [
  "Real-time price, volume, P/E ratio",
  "Company profile (sector, industry, market cap)",
  "Quality score (0-100)",
  "52-week technical trend",
  "News sentiment",
] as const;
export const REQUIRED_FROM_ANALYST = [
  "RSI and moving averages (MA50, MA200) and their interpretation.",
] as const;

/** POST /v1/analyze response (error only set in batch when one ticker fails) */
export const AnalyzeResponseSchema = z.object({
  ticker: z.string(),
  thesis: z.string(),
  summary: z.string().optional(),
  outlook: OutlookSchema.optional(),
  prediction: z.string().optional(),
  error: z.string().optional(),
  company: CompanySnippetSchema.optional(),
  requiredFromResearcher: z.array(z.string()).optional(),
  requiredFromAnalyst: z.array(z.string()).optional(),
  dataUsed: z
    .object({
      marketData: MarketDataSchema.optional(),
      sentiment: SentimentSchema.optional(),
      rsi: RsiSchema.optional(),
      movingAverages: MovingAveragesSchema.optional(),
      profile: ProfileSchema.optional(),
      qualityScore: QualityScoreSchema.optional(),
      technicalTrend: TechnicalTrendSchema.optional(),
    })
    .optional(),
});

export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

/** POST /v1/views/analyze – batch analysis for market view / watchlist */
export const BatchAnalyzeRequestSchema = z.object({
  tickers: z.array(z.string().min(1).max(10).transform((s) => s.toUpperCase())).min(1).max(20),
});
export type BatchAnalyzeRequest = z.infer<typeof BatchAnalyzeRequestSchema>;

export const BatchAnalyzeResponseSchema = z.object({
  results: z.array(AnalyzeResponseSchema),
});
export type BatchAnalyzeResponse = z.infer<typeof BatchAnalyzeResponseSchema>;

/** POST /v1/compare — compare 2–4 tickers (market, profile, quality, technical, sentiment). */
export const CompareRequestSchema = z.object({
  tickers: z.array(z.string().min(1).max(10).transform((s) => s.toUpperCase())).min(2).max(4),
});
export type CompareRequest = z.infer<typeof CompareRequestSchema>;

export const CompareItemSchema = z.object({
  ticker: z.string(),
  marketData: MarketDataSchema.nullable().optional(),
  profile: ProfileSchema.nullable().optional(),
  qualityScore: QualityScoreSchema.nullable().optional(),
  technicalTrend: TechnicalTrendSchema.nullable().optional(),
  sentiment: SentimentSchema.nullable().optional(),
});
export type CompareItem = z.infer<typeof CompareItemSchema>;

export const CompareResponseSchema = z.object({
  items: z.array(CompareItemSchema),
});
export type CompareResponse = z.infer<typeof CompareResponseSchema>;
