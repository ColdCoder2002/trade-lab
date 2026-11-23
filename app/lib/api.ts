/** Typed client for our /api. All prices arrive as exact decimal strings. */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    let message = "Something went wrong. Please try again.";
    let code = "error";
    try {
      const body = (await res.json()) as { error?: { message?: string; code?: string } };
      message = body.error?.message ?? message;
      code = body.error?.code ?? code;
    } catch {}
    throw new ApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}

export type Kind = "EQ" | "INDEX";
export type Instrument = { symbol: string; name: string; kind: Kind; industry: string };
export type InstrumentDetail = Instrument & { indices: string[]; cached: boolean };
export type IndexInfo = { symbol: string; name: string; kind: "broad" | "sector"; members: number };

export type Quote = Instrument & {
  ltp: string;
  open: string;
  high: string;
  low: string;
  prev_close: string;
  change: string;
  change_pct: string;
};
export type QuotesResponse = { quotes: Quote[]; time_ist: string };

export type Interval = "5m" | "15m" | "1h" | "2h" | "4h" | "1d" | "1w" | "1mo";
export type Range = "1d" | "1w" | "1m" | "3m" | "6m" | "1y" | "3y" | "5y" | "all";
export type ApiCandle = { t: number; o: string; h: string; l: string; c: string; v: number };
export type CandlesResponse = {
  symbol: string;
  name: string;
  interval: Interval;
  range: Range;
  candles: ApiCandle[];
};

export type Overview = {
  indices: Quote[];
  gainers: Quote[];
  losers: Quote[];
  heatmap: { symbol: string; industry: string; change_pct: string }[];
  time_ist: string;
};

const q = encodeURIComponent;

export const endpoints = {
  search: (text: string) => api<Instrument[]>(`/api/search?q=${q(text)}`),
  instrument: (symbol: string) => api<InstrumentDetail>(`/api/instruments/${q(symbol)}`),
  indices: () => api<IndexInfo[]>("/api/indices"),
  members: (index: string) => api<Instrument[]>(`/api/indices/${q(index)}/members`),
  quotes: (symbols: string[]) => api<QuotesResponse>(`/api/quotes?symbols=${q(symbols.join(","))}`),
  candles: (symbol: string, interval: Interval, range: Range) =>
    api<CandlesResponse>(`/api/candles?symbol=${q(symbol)}&interval=${interval}&range=${range}`),
  overview: () => api<Overview>("/api/market/overview"),
  recent: () => api<string[]>("/api/recent"),
  addRecent: (symbol: string) =>
    api<string[]>("/api/recent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol }),
    }),
};

/** Where a symbol lives in the app. */
export function hrefFor(i: { symbol: string; kind: Kind }): string {
  return i.kind === "INDEX" ? `/index/${i.symbol}` : `/stock/${i.symbol}`;
}
