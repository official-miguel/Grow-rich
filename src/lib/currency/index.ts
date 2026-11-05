/**
 * Money handling. Amounts are INTEGER MINOR UNITS (e.g. cents). Never floats.
 * Parsing goes from decimal *string* straight to integers, with no float math.
 * Percentages use BigInt so large amounts cannot lose precision.
 *
 * No currency conversion is performed anywhere: there is no exchange-rate source.
 */

export interface CurrencyInfo {
  code: string;
  name: string;
  exponent: number;
  symbol: string;
}

export const CURRENCIES: Record<string, CurrencyInfo> = {
  KES: { code: "KES", name: "Kenyan Shilling", exponent: 2, symbol: "KSh" },
  USD: { code: "USD", name: "US Dollar", exponent: 2, symbol: "$" },
  EUR: { code: "EUR", name: "Euro", exponent: 2, symbol: "€" },
  GBP: { code: "GBP", name: "British Pound", exponent: 2, symbol: "£" },
  UGX: { code: "UGX", name: "Ugandan Shilling", exponent: 0, symbol: "USh" },
  TZS: { code: "TZS", name: "Tanzanian Shilling", exponent: 2, symbol: "TSh" },
  NGN: { code: "NGN", name: "Nigerian Naira", exponent: 2, symbol: "₦" },
  ZAR: { code: "ZAR", name: "South African Rand", exponent: 2, symbol: "R" },
  JPY: { code: "JPY", name: "Japanese Yen", exponent: 0, symbol: "¥" },
};

export const DEFAULT_CURRENCY = "KES";

export function currencyInfo(code: string): CurrencyInfo {
  const c = CURRENCIES[code];
  if (!c) throw new Error(`Unsupported currency: ${code}`);
  return c;
}

export class MoneyError extends Error {}

/** Parse a user-entered decimal string ("1,250.50") into minor units. Returns null if invalid. */
export function parseMoney(input: string, currency: string): number | null {
  const { exponent } = currencyInfo(currency);
  const s = input.trim().replace(/[,\s_]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const negative = s.startsWith("-");
  const [whole, frac = ""] = s.replace("-", "").split(".");
  if (frac.length > exponent) {
    // Reject extra precision rather than silently rounding someone's money.
    if (/[1-9]/.test(frac.slice(exponent))) return null;
  }
  const fracPadded = (frac + "0".repeat(exponent)).slice(0, exponent);
  const big = BigInt(whole + fracPadded);
  const n = Number(big);
  if (!Number.isSafeInteger(n)) return null;
  return negative ? -n : n;
}

/** Plain decimal string for inputs ("1250.50"). */
export function minorToDecimalString(minor: number, currency: string): string {
  const { exponent } = currencyInfo(currency);
  const neg = minor < 0;
  const abs = BigInt(Math.abs(minor)).toString().padStart(exponent + 1, "0");
  const whole = exponent ? abs.slice(0, -exponent) : abs;
  const frac = exponent ? abs.slice(-exponent) : "";
  return `${neg ? "-" : ""}${whole}${exponent ? "." + frac : ""}`;
}

/** Display string such as "KSh 1,250.50". Uses string grouping, no float conversion. */
export function formatMoney(minor: number, currency: string, opts: { compactZeroFraction?: boolean } = {}): string {
  const info = currencyInfo(currency);
  const neg = minor < 0;
  const abs = BigInt(Math.abs(minor)).toString().padStart(info.exponent + 1, "0");
  let whole = info.exponent ? abs.slice(0, -info.exponent) : abs;
  let frac = info.exponent ? abs.slice(-info.exponent) : "";
  whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (opts.compactZeroFraction && /^0+$/.test(frac)) frac = "";
  return `${neg ? "-" : ""}${info.symbol} ${whole}${frac ? "." + frac : ""}`;
}

export function addMoney(a: number, b: number): number {
  const r = a + b;
  if (!Number.isSafeInteger(r)) throw new MoneyError("Amount out of range");
  return r;
}

/** floor(part/total*100) to `decimals` places, using BigInt. */
export function percentOf(part: number, total: number, decimals = 1): number {
  if (total <= 0) return 0;
  const scale = BigInt(10 ** decimals);
  const v = (BigInt(part) * 100n * scale) / BigInt(total);
  return Number(v) / Number(scale);
}
