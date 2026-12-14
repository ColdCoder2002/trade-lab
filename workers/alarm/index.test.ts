import { describe, expect, it, vi } from "vitest";

import { readFileSync } from "node:fs";

import worker, { SCHEDULE, startWorkflow } from "./index";

const env = { GITHUB_TOKEN: "t" };

describe("startWorkflow", () => {
  it("dispatches the Daily candles workflow on main", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(startWorkflow(env, undefined, fetchFn)).resolves.toBe(204);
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
    await expect(startWorkflow(env, undefined, fetchFn)).rejects.toThrow("HTTP 401");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("retries a GitHub outage", async () => {
    vi.useFakeTimers();
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const run = startWorkflow(env, undefined, fetchFn);
    await vi.runAllTimersAsync();
    await expect(run).resolves.toBe(204);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe("schedule", () => {
  it("has a workflow for every cron in wrangler.toml", () => {
    const toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
    const crons = JSON.parse(toml.match(/crons = (\[.*\])/)![1]) as string[];
    expect(crons.sort()).toEqual(Object.keys(SCHEDULE).sort());
  });

  it("starts the login reminder at 08:30 IST on weekdays", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    let job: Promise<unknown> = Promise.resolve();
    await worker.scheduled({ cron: "0 3 * * MON-FRI" }, env, { waitUntil: (p) => (job = p) });
    await job;
    expect(fetchFn.mock.calls[0][0]).toContain("/workflows/login-reminder.yml/dispatches");
    vi.unstubAllGlobals();
  });

  it("starts F&O data at 16:10 IST", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    let job: Promise<unknown> = Promise.resolve();
    await worker.scheduled({ cron: "40 10 * * MON-FRI" }, env, { waitUntil: (p) => (job = p) });
    await job;
    expect(fetchFn.mock.calls[0][0]).toContain("/workflows/fno-data.yml/dispatches");
    vi.unstubAllGlobals();
  });

  it("starts the Sunday chain with Proven stats at 06:00 IST", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    let job: Promise<unknown> = Promise.resolve();
    await worker.scheduled({ cron: "30 0 * * SUN" }, env, { waitUntil: (p) => (job = p) });
    await job;
    expect(fetchFn.mock.calls[0][0]).toContain("/workflows/proven-stats.yml/dispatches");
    vi.unstubAllGlobals();
  });
});
