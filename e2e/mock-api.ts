import type { Page, Request } from "@playwright/test";

export type Me = { client_code: string; name: string };

export const OWNER: Me = { client_code: "OWNER1", name: "Test Owner" };

type Options = {
  /** Signed-in user at page load; null means guest. */
  user?: Me | null;
  /** Login reply: a user on success, or an error message. */
  login?: Me | { error: string; status: number };
};

/** Mocks every /api call so the UI can be tested without Angel or a DB. */
export async function mockApi(page: Page, opts: Options = {}): Promise<Request[]> {
  let user = opts.user ?? null;
  const calls: Request[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    calls.push(req);
    const path = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (path === "/api/health") {
      return json(200, { status: "ok", db: "ok", time_ist: "2026-11-23T10:00:00+05:30" });
    }
    if (path === "/api/auth/me") {
      return user ? json(200, user) : json(401, { error: { code: "not_logged_in", message: "x" } });
    }
    if (path === "/api/auth/login") {
      const reply = opts.login ?? OWNER;
      if ("error" in reply) {
        return json(reply.status, { error: { code: "e", message: reply.error } });
      }
      user = reply;
      return json(200, reply);
    }
    if (path === "/api/auth/logout") {
      user = null;
      return route.fulfill({ status: 204 });
    }
    return json(404, { error: { code: "not_found", message: "Not mocked" } });
  });
  return calls;
}
