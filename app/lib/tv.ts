/** Our symbols -> TradingView symbols (for the embedded TradingView chart). */
const INDEX_TV: Record<string, string> = {
  NIFTY50: "NSE:NIFTY",
  BANKNIFTY: "NSE:BANKNIFTY",
  FINNIFTY: "NSE:CNXFINANCE",
  NIFTYNXT50: "NSE:NIFTYJR",
  NIFTY100: "NSE:CNX100",
  NIFTYMID100: "NSE:CNXMIDCAP",
  NIFTY500: "NSE:CNX500",
  INDIAVIX: "NSE:INDIAVIX",
  NIFTYIT: "NSE:CNXIT",
  NIFTYPVTBANK: "NSE:NIFTYPVTBANK",
  NIFTYPSUBANK: "NSE:CNXPSUBANK",
  NIFTYAUTO: "NSE:CNXAUTO",
  NIFTYPHARMA: "NSE:CNXPHARMA",
  NIFTYFMCG: "NSE:CNXFMCG",
  NIFTYMETAL: "NSE:CNXMETAL",
  NIFTYENERGY: "NSE:CNXENERGY",
  NIFTYREALTY: "NSE:CNXREALTY",
  NIFTYINFRA: "NSE:CNXINFRA",
  NIFTYMEDIA: "NSE:CNXMEDIA",
  NIFTYCONSUMPTION: "NSE:CNXCONSUMPTION",
};

export function tradingViewSymbol(symbol: string, kind: "EQ" | "INDEX"): string {
  if (kind === "INDEX") return INDEX_TV[symbol] ?? `NSE:${symbol}`;
  // TradingView drops characters like "&" and "-" from NSE tickers (M&M -> M_M, BAJAJ-AUTO -> BAJAJ_AUTO).
  return `NSE:${symbol.replace(/[&-]/g, "_")}`;
}
