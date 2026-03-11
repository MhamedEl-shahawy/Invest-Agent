/**
 * Serper (https://serper.dev) — Google Search API for news and search.
 * Use with FMP and other third-party data for richer news and sentiment.
 * Docs: https://serper.dev
 */

const SERPER_API_KEY = process.env.SERPER_API_KEY;
const SERPER_BASE = "https://google.serper.dev";

export type SerperNewsItem = {
  title: string;
  link: string;
  snippet?: string;
  date?: string;
  source?: string;
  imageUrl?: string;
  position?: number;
};

/** Raw response from Serper news endpoint. */
type SerperNewsResponse = {
  news?: SerperNewsItem[];
  [key: string]: unknown;
};

/**
 * Fetch Google News via Serper for a query (e.g. "AAPL stock").
 * Returns empty array if SERPER_API_KEY is not set or request fails.
 */
export async function serperNews(query: string, num = 10): Promise<SerperNewsItem[]> {
  if (!SERPER_API_KEY?.trim()) return [];
  const url = `${SERPER_BASE}/news`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "X-Api-Key": SERPER_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: Math.min(20, Math.max(1, num)) }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as SerperNewsResponse;
    const news = data?.news;
    if (!Array.isArray(news)) return [];
    return news
      .filter((n) => n && typeof n.title === "string" && typeof n.link === "string")
      .map((n) => ({
        title: String(n.title),
        link: String(n.link),
        snippet: typeof n.snippet === "string" ? n.snippet : undefined,
        date: typeof n.date === "string" ? n.date : undefined,
        source: typeof n.source === "string" ? n.source : undefined,
        imageUrl: typeof n.imageUrl === "string" ? n.imageUrl : undefined,
        position: typeof n.position === "number" ? n.position : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Fetch Google organic search results via Serper (e.g. for company research).
 * Returns empty array if SERPER_API_KEY is not set or request fails.
 */
export async function serperSearch(query: string, num = 10): Promise<Array<{ title: string; link: string; snippet?: string }>> {
  if (!SERPER_API_KEY?.trim()) return [];
  const url = `${SERPER_BASE}/search`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "X-Api-Key": SERPER_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: Math.min(20, Math.max(1, num)) }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { organic?: Array<{ title?: string; link?: string; snippet?: string }> };
    const organic = data?.organic;
    if (!Array.isArray(organic)) return [];
    return organic
      .filter((o) => o && typeof o.title === "string" && typeof o.link === "string")
      .map((o) => ({
        title: String(o.title),
        link: String(o.link),
        snippet: typeof o.snippet === "string" ? o.snippet : undefined,
      }));
  } catch {
    return [];
  }
}
