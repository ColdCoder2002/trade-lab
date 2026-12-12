/** Where the chart's time window goes when its candles change. Pure, so it can be tested. */

export type ViewBefore = {
  key: string; // symbol + timeframe shown before
  n: number; // candles before
  from: number | null; // visible logical range before (null: nothing shown yet)
  to: number | null;
};

export type ViewMove =
  | { kind: "latest" } // a new series: open on the latest candles
  | { kind: "follow"; from: number; to: number } // the last candle was in sight: keep the width, move with it
  | { kind: "stay" }; // the user looks at older candles: keep that time window

export function nextView(before: ViewBefore, key: string, n: number): ViewMove {
  if (before.key !== key || before.from === null || before.to === null) return { kind: "latest" };
  const added = n - before.n;
  if (before.to >= before.n - 1.5) return { kind: "follow", from: before.from + added, to: before.to + added };
  return { kind: "stay" };
}
