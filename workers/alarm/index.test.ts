import { describe, expect, it, vi } from "vitest";

import { startDailyCandles } from "./index";

const env = { GITHUB_TOKEN: "t" };

describe("startDailyCandles", () => {
  it("dispatches the Daily candles workflow on main", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(startDailyCandles(env, fetchFn)).resolves.toBe(204);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      "https://api.github.com/repos/ColdCoder2002/trade-lab/actions/workflows/daily-candles.yml/dispatches",
    );
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer t");
    expect(JSON.parse(init.body)).toEqual({ ref: "main" });
  });

  it("does not retry a rejected token", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    await expect(startDailyCandles(env, fetchFn)).rejects.toThrow("HTTP 401");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries a GitHub outage", async () => {
    vi.useFakeTimers();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const run = startDailyCandles(env, fetchFn);
    await vi.runAllTimersAsync();
    await expect(run).resolves.toBe(204);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
