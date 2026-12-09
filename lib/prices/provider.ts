import type { Decimal } from "../money";
import type { ISODate } from "../dates";

export interface DailyClose {
  date: ISODate;
  close: Decimal;
}

export interface Quote {
  symbol: string;
  price: Decimal;
  previousClose: Decimal | null;
  change: Decimal | null;
  marketTime: Date | null;
}

export interface Profile {
  sector: string | null;
  industry: string | null;
  quoteType: string | null;
}

/**
 * Market data source. Implementations receive ONLY ticker symbols — never holdings,
 * quantities or account data.
 */
export interface PriceProvider {
  readonly name: string;
  getQuotes(symbols: string[]): Promise<Map<string, Quote>>;
  /** Daily closes for [from, to] inclusive (split-adjusted closes, not dividend-adjusted). */
  getDailyCloses(symbol: string, from: ISODate, to: ISODate): Promise<DailyClose[]>;
  getProfile(symbol: string): Promise<Profile | null>;
}
