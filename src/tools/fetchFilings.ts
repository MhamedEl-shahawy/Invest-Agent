/**
 * Optional: FMP filings (10-K, etc.) for future use.
 * Stub for v1; same pattern: env key, Zod on I/O.
 */

import { z } from "zod";
import { TickerSchema } from "../schemas/index.js";

const FMP_API_KEY = process.env.FMP_API_KEY;
/** FMP Stable API (SEC Filings by Symbol): stable/sec-filings-search/symbol */
const FMP_BASE = "https://financialmodelingprep.com/stable";

export const FilingSchema = z.object({
  symbol: z.string(),
  filingType: z.string(),
  date: z.string(),
  link: z.string().url().optional(),
});

export type Filing = z.infer<typeof FilingSchema>;

/** Fetch recent SEC filings for a ticker via FMP Stable: sec-filings-search/symbol?symbol=X. */
export async function fetchFilings(ticker: string, limit = 5): Promise<Filing[]> {
  const parsed = TickerSchema.safeParse({ ticker });
  if (!parsed.success || !FMP_API_KEY) return [];
  const to = new Date();
  const from = new Date();
  from.setFullYear(from.getFullYear() - 1);
  const fromStr = from.toISOString().slice(0, 10);
  const toStr = to.toISOString().slice(0, 10);
  const url = `${FMP_BASE}/sec-filings-search/symbol?symbol=${encodeURIComponent(parsed.data.ticker)}&from=${fromStr}&to=${toStr}&page=0&limit=${limit}&apikey=${encodeURIComponent(FMP_API_KEY)}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    const out = data
      .map((r: Record<string, unknown>) => ({
        symbol: String(r.symbol ?? ticker),
        filingType: String(r.type ?? r.formType ?? r.filingType ?? ""),
        date: String(r.fillingDate ?? r.filingDate ?? r.date ?? ""),
        link: typeof r.finalLink === "string" ? r.finalLink : (typeof r.link === "string" ? r.link : undefined),
      }))
      .filter((f: { filingType: string }) => f.filingType);
    return FilingSchema.array().safeParse(out).success ? out : [];
  } catch {
    return [];
  }
}
