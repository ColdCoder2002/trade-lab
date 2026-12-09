// Cloudflare Worker: starts the "Daily candles" workflow on time every weekday evening.
// GitHub's own schedules can start hours late; a workflow_dispatch starts at once.
// The workflow itself stands down on NSE holidays.

export const REPO = "ColdCoder2002/trade-lab";
export const WORKFLOW = "daily-candles.yml";

export interface Env {
  GITHUB_TOKEN: string; // fine-grained, this repo only, Actions read + write
  WORKFLOW?: string; // only to test the alarm with a harmless workflow
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export async function startDailyCandles(env: Env, fetchFn: Fetch = fetch): Promise<number> {
  const workflow = env.WORKFLOW || WORKFLOW;
  const url = `https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`;
  const init: RequestInit = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "trade-lab-alarm",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main" }),
  };
  let status = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    status = (await fetchFn(url, init)).status;
    if (status === 204) return status;
    if (status < 500 && status !== 429) break; // bad token or workflow: retrying won't help
    await new Promise((r) => setTimeout(r, 10_000 * (attempt + 1)));
  }
  throw new Error(`GitHub did not start ${workflow}: HTTP ${status}`);
}

const worker = {
  async scheduled(
    _event: unknown,
    env: Env,
    ctx: { waitUntil(p: Promise<unknown>): void },
  ): Promise<void> {
    ctx.waitUntil(startDailyCandles(env));
  },
};

export default worker;
