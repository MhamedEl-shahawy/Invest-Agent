/**
 * Shared finance API layer: FMP + yahoo-finance2.
 * No tool definitions here; only typed data fetching. All keys from process.env.
 */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import type { MarketData } from "../schemas/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let yahooNoticesSuppressed = false;
async function suppressYahooNotices(): Promise<void> {
  if (yahooNoticesSuppressed) return;
  try {
    const noticesPath = path.join(__dirname, "..", "..", "node_modules", "yahoo-finance2", "esm", "src", "lib", "notices.js");
    const notices = await import(pathToFileURL(noticesPath).href);
    if (typeof notices.suppressNotices === "function") {
      notices.suppressNotices(["yahooSurvey", "ripHistorical"]);
      yahooNoticesSuppressed = true;
    }
  } catch {
    // ignore if path or API not available
  }
}

const FMP_API_KEY = process.env.FMP_API_KEY;
/** FMP Stable API base (see https://site.financialmodelingprep.com/developer/docs) */
const FMP_BASE = "https://financialmodelingprep.com/stable";

/** Raw quote from FMP Stock Quote API: stable/quote?symbol=X */
export async function fmpQuote(ticker: string): Promise<Record<string, unknown> | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/quote?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0] as Record<string, unknown>;
}

/** Batch quotes: stable/batch-quote?symbols=AAPL,MSFT — for portfolio / compare. */
export async function fmpBatchQuote(tickers: string[]): Promise<Array<{ ticker: string; price: number; change?: number; changePercent?: number; volume?: number }>> {
  if (!FMP_API_KEY || tickers.length === 0) return [];
  const symbols = [...new Set(tickers.map((t) => t.toUpperCase()))].slice(0, 30).join(",");
  const url = `${FMP_BASE}/batch-quote?symbols=${encodeURIComponent(symbols)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((r) => {
    const t = String(r.symbol ?? r.ticker ?? "").toUpperCase();
    const price = Number(r.price ?? r.last ?? 0) || 0;
    const change = typeof r.change === "number" ? r.change : undefined;
    const changePercent =
      typeof r.changesPercentage === "number" ? r.changesPercentage
      : typeof (r as Record<string, unknown>).changesPercent === "number" ? (r as Record<string, unknown>).changesPercent as number
      : undefined;
    const volume = typeof r.volume === "number" ? r.volume : undefined;
    return { ticker: t, price, change, changePercent, volume };
  }).filter((q) => q.ticker && q.price > 0);
}

/** Sector performance snapshot: stable/sector-performance-snapshot?date=YYYY-MM-DD. */
export async function fmpSectorPerformance(date?: string): Promise<Array<{ sector: string; changePercent?: number }>> {
  if (!FMP_API_KEY) return [];
  const d = date ?? new Date().toISOString().slice(0, 10);
  const url = `${FMP_BASE}/sector-performance-snapshot?date=${d}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    sector: String(r.sector ?? r.name ?? ""),
    changePercent: typeof r.averageChangePercentage === "number" ? r.averageChangePercentage : typeof r.change === "number" ? r.change : undefined,
  })).filter((s) => s.sector);
}

/** FMP Stock News by symbol: stable/news/stock?symbols=X (Search Stock News API). */
export async function fmpStockNews(ticker: string, limit = 10): Promise<Array<{ title?: string; text?: string; publishedDate?: string }>> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/news/stock?symbols=${encodeURIComponent(ticker)}&page=0&limit=${limit}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return data as Array<{ title?: string; text?: string; publishedDate?: string }>;
}

/** News item for tracker: title, snippet, date, optional url. */
export type NewsItem = { title: string; text?: string; publishedDate?: string; url?: string };

/** Fetch recent stock news for the news tracker (includes url if returned by FMP). */
export async function fmpStockNewsItems(ticker: string, limit = 20): Promise<NewsItem[]> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const apiUrl = `${FMP_BASE}/news/stock?symbols=${encodeURIComponent(ticker)}&page=0&limit=${limit}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(apiUrl);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    title: typeof r.title === "string" ? r.title : "",
    text: typeof r.text === "string" ? r.text : undefined,
    publishedDate: typeof r.publishedDate === "string" ? r.publishedDate : typeof r.date === "string" ? r.date : undefined,
    url: typeof r.url === "string" ? r.url : typeof r.link === "string" ? r.link : undefined,
  })).filter((n) => n.title);
}

/** FMP Company Profile: stable/profile?symbol=X — sector, industry, market cap, CEO, description. */
export async function fmpProfile(ticker: string): Promise<Record<string, unknown> | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/profile?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data) || data.length === 0) return null;
  return data[0] as Record<string, unknown>;
}

/** FMP Financial Ratios: stable/ratios?symbol=X — P/E, debt-to-equity, ROE, liquidity. */
export async function fmpRatios(ticker: string): Promise<Record<string, unknown>[] | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/ratios?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  return data as Record<string, unknown>[];
}

/** FMP Income Statement: stable/income-statement?symbol=X — revenue, expenses, net income. */
export async function fmpIncomeStatement(ticker: string): Promise<Record<string, unknown>[] | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/income-statement?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  return data as Record<string, unknown>[];
}

/** FMP Balance Sheet: stable/balance-sheet-statement?symbol=X — assets, liabilities, debt. */
export async function fmpBalanceSheet(ticker: string): Promise<Record<string, unknown>[] | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/balance-sheet-statement?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  return data as Record<string, unknown>[];
}

/** FMP Cash Flow: stable/cash-flow-statement?symbol=X — operating, investing, financing. */
export async function fmpCashFlow(ticker: string): Promise<Record<string, unknown>[] | null> {
  if (!FMP_API_KEY) throw new Error("FMP_API_KEY is not set");
  const url = `${FMP_BASE}/cash-flow-statement?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const data = await res.json();
  if (!Array.isArray(data)) return null;
  return data as Record<string, unknown>[];
}

const noop = () => {};
/** No-op logger to keep yahoo-finance2 redirect/survey messages out of the terminal. */
const quietLogger = { info: noop, warn: noop, error: noop, debug: noop };

/** Yahoo Finance quote (price, volume, P/E). Call via instance to preserve this context. */
export async function yahooQuote(ticker: string): Promise<Record<string, unknown> | null> {
  await suppressYahooNotices();
  const YahooFinance = (await import("yahoo-finance2")).default;
  const yf = new YahooFinance({ logger: quietLogger });
  const q = await yf.quote(ticker).catch(() => null);
  if (!q || typeof q !== "object") return null;
  return q as unknown as Record<string, unknown>;
}

/** FMP historical EOD: stable/historical-price-eod/full?symbol=X (Stock Price and Volume Data API). */
export async function fmpHistorical(
  ticker: string,
  daysBack = 255
): Promise<Array<{ date: Date; close: number; high?: number; low?: number; open?: number }>> {
  if (!FMP_API_KEY) return [];
  const url = `${FMP_BASE}/historical-price-eod/full?symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  const list = Array.isArray(data) ? data : (data as { historical?: unknown[]; data?: unknown[] })?.historical ?? (data as { data?: unknown[] })?.data ?? [];
  const slice = Array.isArray(list) ? list.slice(-daysBack) : [];
  return slice.map((r: Record<string, unknown>) => ({
    date: r.date ? new Date(r.date as string) : new Date(),
    close: Number(r.close) || 0,
    high: r.high != null ? Number(r.high) : undefined,
    low: r.low != null ? Number(r.low) : undefined,
    open: r.open != null ? Number(r.open) : undefined,
  }));
}

/** Period return: trading days (1M≈21, 3M≈63, 6M≈126, 12M≈252). */
export type PeriodPerformance = {
  period: string;
  tradingDays: number;
  startPrice: number;
  endPrice: number;
  high: number;
  low: number;
  returnPercent: number;
};

/** Compute 1M, 3M, 6M, 12M price performance from historical EOD. */
export async function computePricePerformance(ticker: string): Promise<PeriodPerformance[]> {
  const hist = await fmpHistorical(ticker, 365);
  if (hist.length < 2) return [];
  const periods = [
    { period: "1M", tradingDays: 21 },
    { period: "3M", tradingDays: 63 },
    { period: "6M", tradingDays: 126 },
    { period: "12M", tradingDays: 252 },
  ];
  const result: PeriodPerformance[] = [];
  for (const { period, tradingDays } of periods) {
    const slice = hist.slice(-tradingDays - 1);
    if (slice.length < 2) continue;
    const start = slice[0]!;
    const end = slice[slice.length - 1]!;
    const startPrice = start.close;
    const endPrice = end.close;
    const highs = slice.map((d) => d.high ?? d.close).filter((v) => v > 0);
    const lows = slice.map((d) => d.low ?? d.close).filter((v) => v > 0);
    const high = highs.length ? Math.max(...highs) : endPrice;
    const low = lows.length ? Math.min(...lows) : startPrice;
    const returnPercent = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;
    result.push({
      period,
      tradingDays,
      startPrice,
      endPrice,
      high,
      low,
      returnPercent,
    });
  }
  return result;
}

/** FMP Earnings Calendar: stable/earnings-calendar (from, to, symbol optional). */
export async function fmpEarningsCalendar(opts: { symbol?: string; from?: string; to?: string } = {}): Promise<Array<{ symbol: string; date: string; eps?: number; epsEstimated?: number; revenue?: number; revenueEstimated?: number; time?: string }>> {
  if (!FMP_API_KEY) return [];
  const params = new URLSearchParams({ apikey: FMP_API_KEY });
  if (opts.symbol) params.set("symbol", opts.symbol);
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  const url = `${FMP_BASE}/earnings-calendar?${params.toString()}`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  if (!Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    symbol: String(r.symbol ?? r.ticker ?? ""),
    date: String(r.date ?? r.earningsDate ?? ""),
    eps: typeof r.eps === "number" ? r.eps : undefined,
    epsEstimated: typeof r.epsEstimated === "number" ? r.epsEstimated : undefined,
    revenue: typeof r.revenue === "number" ? r.revenue : undefined,
    revenueEstimated: typeof r.revenueEstimated === "number" ? r.revenueEstimated : undefined,
    time: typeof r.time === "string" ? r.time : undefined,
  })).filter((e) => e.symbol && e.date);
}

/** Build MarketData from FMP quote + Yahoo fallback for P/E. */
export async function fetchMarketData(ticker: string): Promise<MarketData | null> {
  const upper = ticker.toUpperCase();
  const fmp = await fmpQuote(upper);
  const yahoo = await yahooQuote(upper);

  const price = fmp && typeof (fmp.price ?? fmp.changesPercentage) === "number"
    ? Number(fmp.price)
    : yahoo && typeof (yahoo.regularMarketPrice ?? yahoo.regularMarketOpen) === "number"
      ? Number(yahoo.regularMarketPrice ?? yahoo.regularMarketOpen)
      : null;
  if (price == null || Number.isNaN(price)) return null;

  const volume = fmp && typeof fmp.volume === "number"
    ? Number(fmp.volume)
    : yahoo && typeof yahoo.regularMarketVolume === "number"
      ? Number(yahoo.regularMarketVolume)
      : 0;

  let pe: number | null = null;
  if (fmp && typeof (fmp.pe ?? (fmp as Record<string, unknown>).priceEarningsRatio) === "number")
    pe = Number((fmp as Record<string, unknown>).pe ?? (fmp as Record<string, unknown>).priceEarningsRatio);
  else if (yahoo && typeof (yahoo.trailingPE ?? (yahoo as Record<string, unknown>).forwardPE) === "number")
    pe = Number((yahoo as Record<string, unknown>).trailingPE ?? (yahoo as Record<string, unknown>).forwardPE);

  const change = fmp && typeof fmp.change === "number" ? Number(fmp.change) : undefined;
  const changePercent = fmp && typeof (fmp.changesPercentage ?? fmp.changesPercent) === "number"
    ? Number((fmp as Record<string, unknown>).changesPercentage ?? (fmp as Record<string, unknown>).changesPercent)
    : undefined;
  const high = fmp && typeof fmp.dayHigh === "number" ? Number(fmp.dayHigh) : undefined;
  const low = fmp && typeof fmp.dayLow === "number" ? Number(fmp.dayLow) : undefined;

  return {
    ticker: upper,
    price,
    volume,
    pe: pe != null && !Number.isNaN(pe) ? pe : null,
    high,
    low,
    change,
    changePercent,
  };
}
