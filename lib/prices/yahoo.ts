import YahooFinance from "yahoo-finance2";
import { Decimal } from "../money";
import { addDays, fromUTC, type ISODate } from "../dates";
import type { DailyClose, PriceProvider, Profile, Quote } from "./provider";

const dec = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? null : new Decimal(n).toDecimalPlaces(6));

export class YahooPriceProvider implements PriceProvider {
  readonly name = "yahoo";
  private yf: InstanceType<typeof YahooFinance>;

  constructor() {
    this.yf = new YahooFinance({
      // Only Yahoo is contacted: no npm version check, no survey notices.
      versionCheck: false,
      suppressNotices: ["yahooSurvey", "ripHistorical"],
      validation: { logErrors: false },
      queue: { concurrency: 4 },
    });
  }

  async getQuotes(symbols: string[]): Promise<Map<string, Quote>> {
    const out = new Map<string, Quote>();
    if (!symbols.length) return out;
    const res = await this.yf.quote(symbols, { return: "array" }, { validateResult: false });
    for (const q of res as Array<Record<string, unknown>>) {
      const price = dec(q.regularMarketPrice as number);
      if (!price || typeof q.symbol !== "string") continue;
      out.set(q.symbol, {
        symbol: q.symbol, price,
        previousClose: dec(q.regularMarketPreviousClose as number),
        change: dec(q.regularMarketChange as number),
        marketTime: q.regularMarketTime instanceof Date ? q.regularMarketTime : null,
      });
    }
    return out;
  }

  async getDailyCloses(symbol: string, from: ISODate, to: ISODate): Promise<DailyClose[]> {
    const res = await this.yf.chart(symbol, { period1: from, period2: addDays(to, 1), interval: "1d" }, { validateResult: false });
    const quotes = ((res as { quotes?: Array<{ date: Date; close: number | null }> }).quotes ?? []);
    const out: DailyClose[] = [];
    for (const q of quotes) {
      const c = dec(q.close);
      if (!c) continue;
      // Yahoo stamps daily bars at the exchange open; the UTC date is the trading date for US listings.
      const d = fromUTC(new Date(q.date));
      if (d >= from && d <= to) out.push({ date: d, close: c });
    }
    return out;
  }

  async getProfile(symbol: string): Promise<Profile | null> {
    const res = (await this.yf.quoteSummary(symbol, { modules: ["assetProfile", "quoteType"] }, { validateResult: false })) as {
      assetProfile?: { sector?: string; industry?: string }; quoteType?: { quoteType?: string };
    };
    return { sector: res.assetProfile?.sector ?? null, industry: res.assetProfile?.industry ?? null, quoteType: res.quoteType?.quoteType ?? null };
  }
}
