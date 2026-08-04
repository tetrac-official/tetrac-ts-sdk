/**
 * Normalizing 34 venue adapters into one shape.
 *
 * The exchange dispatcher returns whatever the venue's own API returned, lightly
 * wrapped. Field names, casing, nesting depth, and numeric encoding all differ —
 * a balance is `balance` or `total` or `equity`, a price arrives as `1.5` or
 * `"1.5"` or `null`, and an array is sometimes `data` and sometimes
 * `data.positions`. Left to callers, every integrator rewrites this file; the
 * reference app did, and its version is the one ported here.
 *
 * Three rules, each learned from a real venue response and each pinned by a
 * fixture in `test/normalize.test.ts`:
 *
 *   1. **Never `String(value)`.** These fields are `unknown` from 34 sources, and
 *      `String({})` renders the literal text `[object Object]` into a trading
 *      UI. Only primitives convert; anything else falls back.
 *   2. **Infer a position's side from the sign of its size** when the venue omits
 *      a usable label. A cast would let an unrecognised string through and show
 *      long styling on a short position.
 *   3. **Never invent numbers.** A field that cannot be parsed becomes `0` and
 *      the caller can check `raw`, rather than `NaN` propagating into a P&L
 *      calculation.
 *
 * Every normalized record carries `raw` — the venue's untouched row — so an
 * unexpected shape degrades to "the typed fields are empty, look at raw" instead
 * of data loss.
 */

import type { Json } from "../types.js";

/** Narrow an unknown payload to a plain object without throwing. */
export function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Coerce the numeric encodings venues use (`1.5`, `"1.5"`, `null`) to a number.
 *
 * Unparseable input becomes `0`, never `NaN`: these values feed P&L and position
 * sizing, and a `NaN` silently poisons every arithmetic result downstream where a
 * `0` is at least visibly wrong.
 */
export function num(value: unknown): number {
  const parsed = typeof value === "string" ? parseFloat(value) : typeof value === "number" ? value : NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Coerce an unknown payload field to a string.
 *
 * Deliberately not `String(value)` — see rule 1 above. The default fallback is
 * `""` rather than a display placeholder like `"—"`: what to show a user is the
 * caller's decision, and `""` is testable with a plain falsy check.
 */
export function str(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value.length > 0 ? value : fallback;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (typeof value === "boolean") return String(value);
  return fallback;
}

/**
 * Find the array inside a response envelope.
 *
 * Adapters return `data` as an array directly, or wrap it one level deeper under
 * a name like `positions` / `orders` / `balances`. Try the named keys, then any
 * array-valued property, before giving up.
 */
export function arrayFrom(data: unknown, ...keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  const record = obj(data);
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as unknown[];
  for (const value of Object.values(record)) if (Array.isArray(value)) return value as unknown[];
  return [];
}

/** A position's side, as the three values worth rendering. */
export type PositionDirection = "long" | "short" | "merged";

/**
 * Normalize a venue's position side.
 *
 * Trusts the venue's own label only when it is one of the three we render;
 * otherwise falls back to the sign of the size, which is the near-universal
 * convention. See rule 2.
 */
export function direction(value: unknown, size: number): PositionDirection {
  const label = str(value).toLowerCase();
  if (label === "long" || label === "short" || label === "merged") return label;
  return size < 0 ? "short" : "long";
}

/** A single open position, normalized across venues. */
export interface Position {
  symbol: string;
  direction: PositionDirection;
  /** Always positive; the side is carried by `direction`. */
  size: number;
  /** Notional value in USD. */
  volume: number;
  entryPrice: number;
  markPrice: number;
  pnl: number;
  leverage?: number;
  liquidationPrice?: number;
  marginType?: string;
  roe?: number;
  /** The venue's original row, untouched. */
  raw: Json;
}

/** One collateral asset in an account balance. */
export interface Balance {
  asset: string;
  /** Kept as strings — venues report precision that a JS number cannot hold. */
  balance: string;
  available: string;
  locked?: string;
  raw: Json;
}

/** A resting order. */
export interface OpenOrder {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  type: string;
  price?: number;
  quantity: number;
  status: string;
  /** Epoch ms, or `0` when the venue omitted it. */
  timestamp: number;
  filled?: number;
  raw: Json;
}

/** Top of book for a symbol. */
export interface BestBidAsk {
  bid?: number;
  ask?: number;
  /** Midpoint, present only when both sides are. */
  mid?: number;
  raw: Json;
}

export function toPositions(data: unknown): Position[] {
  return (
    arrayFrom(data, "positions")
      .map((row): Position => {
        const p = obj(row);
        const size = num(p.size ?? p.positionAmt ?? p.quantity);
        return {
          symbol: str(p.symbol),
          direction: direction(p.direction ?? p.positionSide ?? p.side, size),
          size: Math.abs(size),
          volume: num(p.volume ?? p.notional),
          entryPrice: num(p.entryPrice ?? p.avgPrice),
          markPrice: num(p.markPrice ?? p.marketPrice),
          pnl: num(p.pnl ?? p.unrealizedPnl ?? p.unrealisedPnl),
          leverage: p.leverage != null ? num(p.leverage) : undefined,
          liquidationPrice: p.liquidationPrice != null ? num(p.liquidationPrice) : undefined,
          marginType: typeof p.marginType === "string" ? p.marginType : undefined,
          roe: p.roe != null ? num(p.roe) : undefined,
          raw: row as Json,
        };
      })
      // Venues differ on whether a flat position is omitted or returned as
      // size 0. Dropping them here means "what you get back is what you hold".
      .filter((position) => position.size > 0)
  );
}

export function toBalances(data: unknown): Balance[] {
  return arrayFrom(data, "balances", "assets").map((row): Balance => {
    const b = obj(row);
    return {
      asset: str(b.asset ?? b.currency ?? b.coin),
      balance: str(b.balance ?? b.total ?? b.equity, "0"),
      available: str(b.available ?? b.free ?? b.availableBalance, "0"),
      locked: b.locked != null ? str(b.locked, "0") : undefined,
      raw: row as Json,
    };
  });
}

export function toOrders(data: unknown): OpenOrder[] {
  return arrayFrom(data, "orders").map((row): OpenOrder => {
    const o = obj(row);
    return {
      id: str(o.id ?? o.orderId),
      symbol: str(o.symbol),
      side: str(o.side, "buy").toLowerCase() === "sell" ? "sell" : "buy",
      type: str(o.type ?? o.orderType, "limit"),
      price: o.price != null ? num(o.price) : undefined,
      quantity: num(o.quantity ?? o.origQty ?? o.size),
      status: str(o.status, "open"),
      timestamp: num(o.timestamp ?? o.time ?? o.createdAt),
      filled: o.filled != null ? num(o.filled) : undefined,
      raw: row as Json,
    };
  });
}

/**
 * Read one side of the book.
 *
 * Three shapes seen in the wild: a nested `{ bestBid: { price, quantity } }`
 * (Hyperliquid and the other DEX adapters), a flat `{ bid, ask }`, and
 * Binance-style `{ bidPrice, askPrice }`. The nested form must be checked first —
 * its sibling `quantity` field means a naive `num()` on the object yields `0`,
 * which reads as a real price of zero.
 */
function side(nested: unknown, ...flat: unknown[]): number | undefined {
  const price = obj(nested).price;
  if (price != null) return num(price);
  const first = flat.find((value) => value != null);
  return first != null ? num(first) : undefined;
}

export function toBestBidAsk(data: unknown): BestBidAsk {
  const d = obj(data);
  const bid = side(d.bestBid, d.bid, d.bidPrice);
  const ask = side(d.bestAsk, d.ask, d.askPrice);
  return {
    bid,
    ask,
    mid: bid !== undefined && ask !== undefined ? (bid + ask) / 2 : undefined,
    raw: data as Json,
  };
}
