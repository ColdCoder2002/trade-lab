"use client";

import { useEffect, useState } from "react";

type Me = { client_code: string; name: string };
type State = { kind: "loading" } | { kind: "guest" } | { kind: "user"; me: Me } | { kind: "error" };

const AUTH_ERRORS: Record<string, string> = {
  state: "Login session expired. Please try again.",
  token: "Angel did not return a login token. Please try again.",
  angel: "Could not verify your Angel login. Please try again.",
  not_allowed: "This Angel account is not allowed to use Trade-Lab.",
};

export function AuthBox() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("auth_error");
    if (code) window.history.replaceState(null, "", "/");
    fetch("/api/auth/me")
      .finally(() => {
        if (code) setAuthError(AUTH_ERRORS[code] ?? "Login failed. Please try again.");
      })
      .then(async (r) => {
        if (r.status === 401) return setState({ kind: "guest" });
        if (!r.ok) throw new Error(String(r.status));
        setState({ kind: "user", me: (await r.json()) as Me });
      })
      .catch(() => setState({ kind: "error" }));
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setState({ kind: "guest" });
  }

  return (
    <div className="flex flex-col items-center gap-3">
      {authError && <p className="text-sm text-red-500">{authError}</p>}
      {state.kind === "loading" && <p className="text-sm text-zinc-400">Checking login…</p>}
      {state.kind === "error" && (
        <p className="text-sm text-red-500">Could not check login. Please refresh.</p>
      )}
      {state.kind === "guest" && (
        <a
          href="/api/auth/login"
          className="rounded-lg bg-emerald-600 px-5 py-2.5 font-medium text-white hover:bg-emerald-500"
        >
          Login with Angel One
        </a>
      )}
      {state.kind === "user" && (
        <div className="flex items-center gap-3">
          <span>
            Hi <b>{state.me.name || state.me.client_code}</b> ({state.me.client_code})
          </span>
          <button
            onClick={logout}
            className="rounded-lg border border-zinc-500 px-3 py-1.5 text-sm hover:bg-zinc-800"
          >
            Logout
          </button>
        </div>
      )}
    </div>
  );
}
