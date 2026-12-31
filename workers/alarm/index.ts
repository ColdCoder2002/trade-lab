// Cloudflare Worker: starts GitHub workflows on time every weekday.
// GitHub's own schedules can start hours late; a workflow_dispatch starts at once.
// The workflows themselves handle NSE holidays.

export const REPO = "ColdCoder2002/trade-lab";
export const WORKFLOW = "daily-candles.yml";

// Cron (UTC, as in wrangler.toml) -> workflow it starts.
export const SCHEDULE: Record<string, string> = {
  "0 3 * * MON-FRI": "login-reminder.yml", // 08:30 IST; the API skips NSE holidays
  "40 10 * * MON-FRI": "fno-data.yml", // 16:10 IST: options vanish from Angel after expiry
  "0 13 * * MON-FRI": WORKFLOW, // 18:30 IST: the evening Telegram messages are out by 20:00
  "30 0 * * SUN": "proven-stats.yml", // Sunday 06:00 IST; Pattern edges and the weekly report follow
};

export interface Env {
  GITHUB_TOKEN: string; // fine-grained, this repo only, Actions read + write
  WORKFLOW?: string; // only to test the alarm with a harmless workflow
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export async function startWorkflow(
  env: Env,
  name: string = WORKFLOW,
  fetchFn: Fetch = fetch,
): Promise<number> {
  const workflow = env.WORKFLOW || name;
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
    event: { cron: string },
    env: Env,
    ctx: { waitUntil(p: Promise<unknown>): void },
  ): Promise<void> {
    const name = SCHEDULE[event.cron];
    if (!name) throw new Error(`No workflow for cron ${event.cron}`);
    ctx.waitUntil(startWorkflow(env, name));
  },
};

export default worker;
