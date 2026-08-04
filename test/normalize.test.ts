/**
 * Venue-shape normalization.
 *
 * The fixtures below are the point of this file. They are the shapes the
 * reference integration actually hit across 34 venue adapters, and each one
 * exists because a naive implementation gets it wrong in a way that is invisible
 * until it reaches a trading UI:
 *
 *   - a nested `{ bestBid: { price, quantity } }` read naively yields `0`, which
 *     renders as a real price of zero rather than "unknown";
 *   - a position whose venue omits a side label gets long styling on a short
 *     position;
 *   - a flat position returned as `size: 0` shows up as a holding the user does
 *     not have;
 *   - `String({})` puts the literal text `[object Object]` on screen;
 *   - an unparseable number becomes `NaN` and poisons every P&L downstream.
 *
 * Treat these as a wire contract, like `test/account.test.ts`'s vectors: if one
 * fails, the normalizer regressed. Add to them when a new venue shape turns up.
 */

import { describe, expect, it } from "vitest";
import {
  arrayFrom,
  direction,
  num,
  obj,
  str,
  toBalances,
  toBestBidAsk,
  toOrders,
  toPositions,
} from "../src/resources/normalize.js";

describe("primitives", () => {
  it("num coerces venue encodings and never yields NaN", () => {
    expect(num(1.5)).toBe(1.5);
    expect(num("1.5")).toBe(1.5);
    expect(num("-0.25")).toBe(-0.25);
    // The rule: unparseable becomes 0, never NaN — a NaN silently poisons every
    // arithmetic result downstream, where a 0 is at least visibly wrong.
    for (const bad of [null, undefined, "", "abc", {}, [], NaN, Infinity]) {
      expect(num(bad)).toBe(0);
    }
  });

  it("str never renders [object Object]", () => {
    expect(str("BTCUSDT")).toBe("BTCUSDT");
    expect(str(42)).toBe("42");
    expect(str(true)).toBe("true");
    // The whole reason this is not `String(value)`.
    expect(str({})).toBe("");
    expect(str({ nested: 1 })).toBe("");
    expect(str([1, 2])).toBe("");
    expect(str(null)).toBe("");
    expect(str(undefined, "0")).toBe("0");
    expect(str("", "fallback")).toBe("fallback");
  });

  it("obj narrows without throwing", () => {
    expect(obj({ a: 1 })).toEqual({ a: 1 });
    for (const bad of [null, undefined, 5, "x", [1]]) expect(obj(bad)).toEqual({});
  });

  it("arrayFrom digs one level for the payload array", () => {
    expect(arrayFrom([1, 2])).toEqual([1, 2]);
    expect(arrayFrom({ positions: [1] }, "positions")).toEqual([1]);
    // Falls back to any array-valued property when the key is not one we named.
    expect(arrayFrom({ somethingElse: [7] }, "positions")).toEqual([7]);
    expect(arrayFrom({ a: 1 }, "positions")).toEqual([]);
    expect(arrayFrom(null, "positions")).toEqual([]);
  });

  it("direction prefers the venue label, else the sign of size", () => {
    expect(direction("long", -5)).toBe("long");
    expect(direction("SHORT", 5)).toBe("short");
    expect(direction("merged", 0)).toBe("merged");
    // Unrecognised or absent label → sign of size.
    expect(direction(undefined, -5)).toBe("short");
    expect(direction(undefined, 5)).toBe("long");
    expect(direction("BOTH", -5)).toBe("short");
    expect(direction({}, -5)).toBe("short");
  });
});

describe("toBestBidAsk — the three shapes", () => {
  it("nested { bestBid: { price, quantity } } (Hyperliquid and other DEX adapters)", () => {
    // Checked FIRST in the implementation: the sibling `quantity` means a naive
    // num() on the object returns 0, which reads as a real price of zero.
    const book = toBestBidAsk({
      bestBid: { price: "42000.5", quantity: "1.2" },
      bestAsk: { price: "42001.5", quantity: "0.8" },
    });
    expect(book.bid).toBe(42000.5);
    expect(book.ask).toBe(42001.5);
    expect(book.mid).toBe(42001);
  });

  it("flat { bid, ask }", () => {
    const book = toBestBidAsk({ bid: 100, ask: 102 });
    expect([book.bid, book.ask, book.mid]).toEqual([100, 102, 101]);
  });

  it("Binance-style { bidPrice, askPrice }", () => {
    const book = toBestBidAsk({ bidPrice: "99.5", askPrice: "100.5" });
    expect([book.bid, book.ask, book.mid]).toEqual([99.5, 100.5, 100]);
  });

  it("leaves a missing side undefined rather than 0, and omits mid", () => {
    const book = toBestBidAsk({ bid: 100 });
    expect(book.bid).toBe(100);
    expect(book.ask).toBeUndefined();
    expect(book.mid).toBeUndefined();
    expect(toBestBidAsk({}).mid).toBeUndefined();
  });

  it("keeps a legitimate zero distinguishable from absent", () => {
    expect(toBestBidAsk({ bid: 0, ask: 0 }).bid).toBe(0);
    expect(toBestBidAsk({}).bid).toBeUndefined();
  });

  it("preserves raw", () => {
    const payload = { bestBid: { price: 1, quantity: 2 } };
    expect(toBestBidAsk(payload).raw).toEqual(payload);
  });
});

describe("toPositions", () => {
  it("infers side from the sign of size when the venue omits a label", () => {
    const [short, long] = toPositions([
      { symbol: "BTCUSDT", size: -0.5, entryPrice: 42000 },
      { symbol: "ETHUSDT", size: 2, entryPrice: 2200 },
    ]);
    expect(short).toMatchObject({ symbol: "BTCUSDT", direction: "short", size: 0.5 });
    expect(long).toMatchObject({ symbol: "ETHUSDT", direction: "long", size: 2 });
  });

  it("drops flat positions returned as size 0", () => {
    // Some venues omit a closed position; others return it with size 0. Without
    // this filter the UI shows a holding the user does not have.
    const positions = toPositions([
      { symbol: "BTCUSDT", size: 0 },
      { symbol: "ETHUSDT", size: "0" },
      { symbol: "SOLUSDT", size: 1.5 },
    ]);
    expect(positions.map((p) => p.symbol)).toEqual(["SOLUSDT"]);
  });

  it("reads the field aliases venues use", () => {
    const [binance] = toPositions([
      {
        symbol: "BTCUSDT",
        positionAmt: "-0.5",
        positionSide: "SHORT",
        notional: "21000",
        avgPrice: "42000",
        markPrice: "41000",
        unrealizedPnl: "500",
        leverage: "10",
        liquidationPrice: "45000",
        marginType: "cross",
      },
    ]);
    expect(binance).toMatchObject({
      direction: "short",
      size: 0.5,
      volume: 21000,
      entryPrice: 42000,
      markPrice: 41000,
      pnl: 500,
      leverage: 10,
      liquidationPrice: 45000,
      marginType: "cross",
    });
  });

  it("accepts both the bare array and a nested envelope", () => {
    const row = { symbol: "BTCUSDT", size: 1 };
    expect(toPositions([row])).toHaveLength(1);
    expect(toPositions({ positions: [row] })).toHaveLength(1);
    expect(toPositions({ data: [row] })).toHaveLength(1);
    expect(toPositions(null)).toEqual([]);
    expect(toPositions({ positions: [] })).toEqual([]);
  });

  it("survives a row of total garbage without throwing", () => {
    // The typed fields go empty and `raw` carries the truth — the alternative is
    // an exception that takes down a positions panel over one bad row.
    const positions = toPositions([{ symbol: { nope: 1 }, size: "abc" }, null, "string", 42]);
    expect(positions).toEqual([]); // all have size 0 after coercion, so all are dropped
    const [kept] = toPositions([{ symbol: { nope: 1 }, size: 1 }]);
    expect(kept!.symbol).toBe(""); // NOT "[object Object]"
    expect(kept!.raw).toEqual({ symbol: { nope: 1 }, size: 1 });
  });

  it("omits optional fields the venue did not send", () => {
    const [p] = toPositions([{ symbol: "BTCUSDT", size: 1 }]);
    expect(p!.leverage).toBeUndefined();
    expect(p!.liquidationPrice).toBeUndefined();
    expect(p!.marginType).toBeUndefined();
    expect(p!.roe).toBeUndefined();
  });
});

describe("toBalances", () => {
  it("reads the asset/amount aliases and keeps amounts as strings", () => {
    const balances = toBalances([
      { asset: "USDT", balance: "1000.123456789012345678", available: "900" },
      { currency: "BTC", total: "0.5", free: "0.4", locked: "0.1" },
      { coin: "ETH", equity: 2, availableBalance: 1.5 },
    ]);
    expect(balances[0]).toMatchObject({
      asset: "USDT",
      // Precision beyond a JS number's reach must survive verbatim.
      balance: "1000.123456789012345678",
      available: "900",
    });
    expect(balances[1]).toMatchObject({ asset: "BTC", balance: "0.5", available: "0.4", locked: "0.1" });
    expect(balances[2]).toMatchObject({ asset: "ETH", balance: "2", available: "1.5" });
    expect(balances[2]!.locked).toBeUndefined();
  });

  it("defaults missing amounts to '0', not to a placeholder", () => {
    const [b] = toBalances([{ asset: "USDT" }]);
    expect(b).toMatchObject({ asset: "USDT", balance: "0", available: "0" });
  });

  it("digs the envelope", () => {
    expect(toBalances({ balances: [{ asset: "USDT" }] })).toHaveLength(1);
    expect(toBalances({ assets: [{ asset: "USDT" }] })).toHaveLength(1);
    expect(toBalances(undefined)).toEqual([]);
  });
});

describe("toOrders", () => {
  it("normalizes side, type, status and the id/quantity aliases", () => {
    const [a, b] = toOrders([
      { id: "1", symbol: "BTCUSDT", side: "SELL", type: "LIMIT", price: "42000", quantity: "0.5", status: "NEW", timestamp: 1700000000000 },
      { orderId: 2, symbol: "ETHUSDT", side: "buy", orderType: "market", origQty: 1, createdAt: 1700000000001, filled: 0.5 },
    ]);
    expect(a).toMatchObject({ id: "1", side: "sell", type: "LIMIT", price: 42000, quantity: 0.5, status: "NEW", timestamp: 1700000000000 });
    expect(b).toMatchObject({ id: "2", side: "buy", type: "market", quantity: 1, timestamp: 1700000000001, filled: 0.5 });
  });

  it("defaults an unrecognised side to buy rather than guessing", () => {
    // Only an explicit "sell" makes it a sell; anything else is a buy. A wrong
    // guess here is a wrong-direction order in the UI.
    expect(toOrders([{ side: "SELL" }])[0]!.side).toBe("sell");
    expect(toOrders([{ side: "weird" }])[0]!.side).toBe("buy");
    expect(toOrders([{}])[0]!.side).toBe("buy");
  });

  it("defaults type and status, and leaves price undefined when absent", () => {
    const [o] = toOrders([{ symbol: "BTCUSDT" }]);
    expect(o).toMatchObject({ id: "", type: "limit", status: "open", quantity: 0, timestamp: 0 });
    expect(o!.price).toBeUndefined();
    expect(o!.filled).toBeUndefined();
  });
});
