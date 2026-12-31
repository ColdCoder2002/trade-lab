import { describe, expect, it } from "vitest";

import type { FnoCall, FnoCalls, FnoHistory, FnoTrade, FnoWatch } from "./book";
import { byDay, countdown, hitBy, historyItems, moneyUsed, onTrack, pnlOf, positionsOf, priceNow, splitLabel, statusLabel, summary, todayItems, tokensOf, track, walletItems, walletMoney, withHits, withPeak, type CallItem } from "./calls";

const call = (over: Partial<FnoCall> = {}): FnoCall =>
  ({
    id: 1, day: "2026-12-31", strategy: "x", strategy_name: "X", reason: "r", side: "PE", label: "NIFTY 05 JAN 25050 PE", at_ts: 1000, valid_till: 1900,
    entry: "112.95", max_entry: "118", stop: "104", target: "135.45", stop_level: "25093", target_level: "25024", lot_size: 65, status: "OPEN",
    exit_ts: null, exit_price: null, r: null, test: false, mine: { lots: 5, skip: "", order_id: null }, ...over,
  }) as FnoCall;
const watch = (over: Partial<FnoWatch> = {}): FnoWatch =>
  ({
    id: 1, at_ts: 2000, side: "CE", skipped: false, call_id: null, strategies: [], valid_till: 2900, label: "NIFTY 05 JAN 25200 CE", spot: "25175",
    entry: "144.80", max_entry: "152.05", stop: "126.70", target: "184", stop_level: "25137.75", target_level: "25248", lot_size: 65, token: "9",
    mine: { lots: 5, skip: "", order_id: null }, ...over,
  }) as FnoWatch;
const page = (calls: FnoCall[], w: FnoWatch[]): FnoCalls => ({ calls, watch: w, today: "2026-12-31" }) as unknown as FnoCalls;

/** A closed item: entry and exit prices, times in minutes. */
const done = (entry: number, exit: number, from: number, to: number, day = "2026-12-31"): CallItem => ({
  key: `watch-${from}`, kind: "watch", id: from, day, ts: from * 60, name: "NIFTY 25100", expiry: "05 Jan", side: "CE", test: false, why: [],
  entry, stop: entry - 10, target: entry + 20, lotSize: 65, status: exit > entry ? "TARGET" : "STOP", exitTs: to * 60, exitPrice: exit, trade: null, testing: true,
});

describe("today", () => {
  it("newest first; a signal that made a call shows on it, one against the trend is hidden", () => {
    const why = [{ key: "x", name: "X", tier: "live", reason: "r" }, { key: "y", name: "Y", tier: "near", reason: "s" }];
    const items = todayItems(
      page([call(), call({ id: 2, day: "2026-12-30" })], [watch(), watch({ id: 5, call_id: 1, strategies: why }), watch({ id: 6, skipped: true })]),
    );
    expect(items.map((i) => i.key)).toEqual(["watch-1", "call-1"]);
    expect(items[1].why.map((w) => w.key)).toEqual(["x", "y"]);
    expect(items[0]).toMatchObject({ name: "NIFTY 25200", expiry: "05 Jan", ts: 2300 });
  });

  it("a call without its signal row shows its own strategy", () => {
    expect(todayItems(page([call()], []))[0].why).toEqual([{ key: "x", name: "X", tier: "live", reason: "r" }]);
  });

  it("splits labels and keeps odd ones whole", () => {
    expect(splitLabel("NIFTY 05 JAN 25200 CE")).toEqual({ name: "NIFTY 25200", expiry: "05 Jan" });
    expect(splitLabel("NIFTY CE")).toEqual({ name: "NIFTY", expiry: "" });
  });
});

describe("money", () => {
  // the real calls of 31 Dec 2026: 3 won, 5 lost, +2,249 at 2 lots of 65
  const day = [
    done(178.25, 150.2, 610, 635), done(118.15, 103.5, 610, 778), done(163.45, 184.15, 645, 655), done(115.7, 140.2, 665, 696),
    done(112.95, 104, 700, 706), done(110.75, 101.2, 720, 722), done(111, 96.25, 730, 765), done(168, 216.05, 765, 784),
  ];

  it("used and P&L at 2 lots", () => {
    expect(moneyUsed(day[7], 2)).toBe(21840);
    expect(pnlOf(day[7], 2)).toBe(6246.5);
    expect(pnlOf({ ...day[7], status: "OPEN" }, 2)).toBeNull();
  });

  it("sums the day", () => {
    expect(summary(day, 2)).toEqual({
      closed: 8, won: 3, lost: 5, winRate: 38, pnl: 2249, avgProfit: 4040.83, avgLoss: -1974.7, avgMoney: 17521.56, most: 38532,
    });
  });

  it("an exit frees its money for an entry at the same time; days are counted apart", () => {
    expect(summary([done(100, 110, 600, 610), done(100, 110, 610, 620)], 2).most).toBe(13000);
    expect(summary([done(100, 110, 600, 620), done(100, 110, 600, 620, "2026-12-30")], 2).most).toBe(13000);
  });

  it("nothing yet", () => {
    expect(summary([], 2)).toMatchObject({ closed: 0, winRate: 0, avgProfit: null, avgMoney: 0, most: 0 });
  });
});

describe("history", () => {
  it("reads the API's rows and groups them by day, newest first", () => {
    const row = { side: "CE", label: "NIFTY 05 JAN 25200 CE", strategies: [], entry: "100", stop: "90", target: null, lot_size: 65, status: "STOP", exit_price: "90", r: "-1", small: "-1300" };
    const h = {
      items: [
        { ...row, kind: "watch", id: 1, day: "2026-12-29", at_ts: 10, exit_ts: 20 },
        { ...row, kind: "call", id: 1, day: "2026-12-30", at_ts: 100, exit_ts: 200, trade: { price: "101", qty: 65, exit: null } },
      ],
    } as unknown as FnoHistory;
    const items = historyItems(h);
    expect(byDay(items).map((d) => [d.day, d.items.map((i) => i.key)])).toEqual([["2026-12-30", ["call-1"]], ["2026-12-29", ["watch-1"]]]);
    expect(items[0].trade?.price).toBe("101");
    expect(pnlOf(items[1], 2)).toBe(-1300);
  });
});

describe("wallet", () => {
  const trade = (over: Partial<FnoTrade> = {}): FnoTrade => ({ ts: 2310, price: "145.80", qty: 130, auto: true, exit: null, exit_ts: null, closed_by: null, charges: null, net: null, ...over });
  const sold = trade({ exit: "184", exit_ts: 2900, closed_by: "TARGET", charges: "75.40", net: "4890.60" });
  const mine = (t: FnoTrade) => ({ lots: 5, skip: "", order_id: 7, trade: t });

  it("only what was bought, at the wallet's own prices, after charges", () => {
    const items = walletItems(todayItems(page([call()], [watch({ mine: mine(sold) })])));
    expect(items.map((i) => i.key)).toEqual(["watch-1"]);
    expect(items[0]).toMatchObject({ ts: 2310, entry: 145.8, exitPrice: 184, status: "TARGET", own: { auto: true, qty: 130 } });
    expect([moneyUsed(items[0], 2), pnlOf(items[0], 2)]).toEqual([18954, 4890.6]);
    expect(summary(items, 2)).toMatchObject({ closed: 1, won: 1, pnl: 4890.6 });
  });

  it("stays open until the wallet sells, whatever the signal did, with the wallet's stop", () => {
    const today = todayItems(page([], [watch({ status: "TARGET", exit_price: "184", exit_ts: 2500, mine: mine(trade()) })]));
    const [i] = walletItems(today, [{ token: "9", qty: 130, stop: "150.00", target: null } as never]);
    expect(i).toMatchObject({ status: "OPEN", exitPrice: null, stop: 150, target: null });
    expect(pnlOf(i, 2)).toBeNull();
    expect(pnlOf(today[0], 2)).toBe(5096); // Testing keeps its own result
  });

  it("sold by hand or at 15:15 is closed", () => {
    const status = (closed_by: string) => walletItems(todayItems(page([], [watch({ mine: mine({ ...sold, closed_by }) })])))[0].status;
    expect(["EXIT", "SQUAREOFF", "STOP"].map(status)).toEqual(["CLOSE", "CLOSE", "STOP"]);
  });

  it("the wallet's value and the money in trades", () => {
    const wallet = { opening: "1000000", locked: "0", cash: "0", premium_held: "18954.00", margin_held: "0", blocked: "100.5", realized: "1500.25", charges: "152.25", resets: 0 };
    expect(walletMoney({ wallet } as never)).toEqual({ now: 1001348, inTrades: 19054.5 });
  });
});

describe("live", () => {
  const [ce, pe] = todayItems(page([call()], [watch()]));

  it("a Nifty price hits the target or the stop, the right way round for puts", () => {
    expect([25200, 25248, 25137.75].map((p) => hitBy(ce, p))).toEqual([null, "TARGET", "STOP"]);
    expect([25050, 25024, 25093].map((p) => hitBy(pe, p))).toEqual([null, "TARGET", "STOP"]);
    expect(hitBy({ ...ce, status: "STOP" }, 25300)).toBeNull();
    expect(hitBy({ ...ce, entry: null }, 25300)).toBeNull();
  });

  it("shows the hit until the server's own result arrives", () => {
    const hits = { "watch-1": { status: "TARGET", ts: 2500, price: 183 } as const };
    expect(withHits([ce, pe], hits).map((i) => [i.status, i.exitPrice])).toEqual([["TARGET", 183], ["OPEN", null]]);
    const server = { ...ce, status: "TARGET" as const, exitPrice: 184 };
    expect(withHits([server], hits)[0].exitPrice).toBe(184);
  });

  it("places a price on the track and counts down", () => {
    expect([126.7, 155.35, 184, 200].map((p) => Math.round(onTrack(ce.stop, ce.target, p)))).toEqual([0, 50, 100, 100]);
    expect([372, 9.7, -3].map(countdown)).toEqual(["6:12", "0:09", "0:00"]);
  });
});

describe("straddle and strangle", () => {
  const pair = { token2: "8", peak: "180", stop_pct: "30", arm_pct: "50", give_pct: "30", order2_id: null };
  const both = (over: Partial<FnoWatch> = {}) =>
    todayItems(page([], [watch({ side: "SD", label: "NIFTY 05 JAN 25200 CE + 25200 PE", entry: "180", stop: "126", target: null, pair, ...over })]))[0];

  it("is one item: both options, one price", () => {
    const i = both();
    expect(i).toMatchObject({ name: "NIFTY 25200", expiry: "05 Jan", side: "CE + PE", stop: 126, target: null });
    expect(both({ side: "SG", label: "NIFTY 05 JAN 25300 CE + 25100 PE" }).name).toBe("NIFTY 25300/25100");
    expect(tokensOf(i)).toEqual(["9", "8"]);
    expect(moneyUsed(i, 2)).toBe(23400);
    expect(priceNow(i, (t) => ({ 9: 120.5, 8: 70.25 })[t])).toBe(190.75);
    expect(priceNow(i, (t) => ({ 9: 120.5 })[t])).toBeNull();
    expect(hitBy(i, 1)).toBeNull(); // Nifty's level says nothing about it
  });

  it("the stop loss follows the best price once half is made", () => {
    const names = (i: CallItem) => track(i).map((m) => [m.name, m.price]);
    expect(names(both())).toEqual([["Stop loss", 126], ["Entry", 180], ["Stop starts to follow", 270]]);
    const up = withPeak(both(), 280);
    expect(names(up)).toEqual([["Entry", 180], ["Stop loss", 250], ["Best so far", 280]]);
    expect(withPeak(up, 260)).toBe(up); // never back down
    expect(names(both({ pair: { ...pair, peak: "280" } }))).toEqual(names(up)); // the server's own
    expect(statusLabel(both({ status: "TARGET" }))).toBe("Profit booked");
  });

  it("in the wallet: one trade, priced from both positions", () => {
    const trade = { ts: 2400, price: "181", qty: 130, auto: true, exit: null, exit_ts: null, closed_by: null, charges: null, net: null };
    const [own] = walletItems([both({ mine: { lots: 0, skip: "", order_id: 4, trade } })], []);
    expect(own).toMatchObject({ entry: 181, stop: 126, status: "OPEN" });
    expect(withPeak(own, 280).stop).toBe(250); // the signal's own floor, whatever was paid
    const held = (token: string) => ({ token, qty: 130 }) as never;
    expect(positionsOf(own, [held("9"), held("8")])).toHaveLength(2);
    expect(positionsOf(own, [held("9")])).toBeNull();
  });
});
