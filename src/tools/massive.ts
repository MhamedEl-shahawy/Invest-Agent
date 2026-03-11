/**
 * Massive API integration for rich content (description, branding, address).
 * See https://massive.com/docs — Ticker Overview: GET /v3/reference/tickers/{ticker}
 * Use with FMP to enrich profile/snapshot responses.
 */

const MASSIVE_API_KEY = process.env.MASSIVE_API_KEY;
const MASSIVE_BASE = process.env.MASSIVE_BASE_URL || "https://api.massive.com";

export type MassiveTickerOverview = {
  ticker: string;
  name?: string;
  description?: string;
  logoUrl?: string;
  iconUrl?: string;
  homepageUrl?: string;
  address?: { address1?: string; city?: string; state?: string; postal_code?: string };
  marketCap?: number;
  totalEmployees?: number;
  sicCode?: string;
  sicDescription?: string;
  primaryExchange?: string;
  listDate?: string;
};

/**
 * Fetch ticker overview from Massive for rich content (description, branding, address).
 * Returns null if MASSIVE_API_KEY is not set or the request fails.
 */
export async function fetchMassiveTickerOverview(ticker: string): Promise<MassiveTickerOverview | null> {
  if (!MASSIVE_API_KEY?.trim()) return null;
  const url = `${MASSIVE_BASE}/v3/reference/tickers/${encodeURIComponent(ticker.toUpperCase())}`;
  try {
    const res = await fetch(url, {
      headers: {
        "x-api-key": MASSIVE_API_KEY,
        "Accept": "application/json",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Record<string, unknown>;
      status?: string;
    };
    const r = data?.results;
    if (!r || typeof r !== "object") return null;
    const branding = r.branding as Record<string, string> | undefined;
    const address = r.address as Record<string, string> | undefined;
    return {
      ticker: String(r.ticker ?? ticker).toUpperCase(),
      name: typeof r.name === "string" ? r.name : undefined,
      description: typeof r.description === "string" ? r.description : undefined,
      logoUrl: branding?.logo_url ?? undefined,
      iconUrl: branding?.icon_url ?? undefined,
      homepageUrl: typeof r.homepage_url === "string" ? r.homepage_url : undefined,
      address: address && typeof address === "object"
        ? {
            address1: typeof address.address1 === "string" ? address.address1 : undefined,
            city: typeof address.city === "string" ? address.city : undefined,
            state: typeof address.state === "string" ? address.state : undefined,
            postal_code: typeof address.postal_code === "string" ? address.postal_code : undefined,
          }
        : undefined,
      marketCap: typeof r.market_cap === "number" ? r.market_cap : undefined,
      totalEmployees: typeof r.total_employees === "number" ? r.total_employees : undefined,
      sicCode: typeof r.sic_code === "string" ? r.sic_code : undefined,
      sicDescription: typeof r.sic_description === "string" ? r.sic_description : undefined,
      primaryExchange: typeof r.primary_exchange === "string" ? r.primary_exchange : undefined,
      listDate: typeof r.list_date === "string" ? r.list_date : undefined,
    };
  } catch {
    return null;
  }
}
