"use client";

import { motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";

import { StockPanel } from "./stock-panel";

type Me = { client_code: string; name: string };
type State = { kind: "loading" } | { kind: "guest" } | { kind: "user"; me: Me } | { kind: "error" };

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    if (body.error?.message) return body.error.message;
  } catch {}
  return "Login failed. Please try again.";
}

export function AuthBox() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    fetch("/api/auth/me")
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

  if (state.kind === "loading") return <p className="text-sm text-zinc-400">Checking login…</p>;
  if (state.kind === "error")
    return <p className="text-sm text-red-500">Could not check login. Please refresh.</p>;
  if (state.kind === "guest") return <LoginForm onLogin={(me) => setState({ kind: "user", me })} />;
  return (
    <div className="flex w-full flex-col items-center gap-5">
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
      <StockPanel symbol="RELIANCE" />
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-zinc-600 bg-transparent px-3 py-2 outline-none focus:border-emerald-500";

function LoginForm({ onLogin }: { onLogin: (me: Me) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_code: String(data.get("client_code") ?? "").trim(),
          mpin: String(data.get("mpin") ?? ""),
          totp: String(data.get("totp") ?? ""),
        }),
      });
      if (!res.ok) {
        setError(await errorMessage(res));
        (form.elements.namedItem("totp") as HTMLInputElement).value = "";
        return;
      }
      form.reset();
      onLogin((await res.json()) as Me);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
      method="post"
      action="/api/auth/login"
      onSubmit={submit}
      className="flex w-full max-w-xs flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 text-left shadow-lg shadow-black/30"
    >
      <label className="text-sm">
        Angel client code
        <input name="client_code" required autoComplete="username" className={inputCls} />
      </label>
      <label className="text-sm">
        MPIN
        <input
          name="mpin"
          type="password"
          inputMode="numeric"
          pattern="\d{4,6}"
          required
          autoComplete="current-password"
          className={inputCls}
        />
      </label>
      <label className="text-sm">
        TOTP (6 digits from authenticator)
        <input
          name="totp"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          required
          autoComplete="one-time-code"
          className={inputCls}
        />
      </label>
      {error && <p className="text-sm text-red-500">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-emerald-600 px-5 py-2.5 font-medium text-white hover:bg-emerald-500 disabled:opacity-60"
      >
        {busy ? "Logging in…" : "Login with Angel"}
      </button>
      <p className="text-xs text-zinc-500">
        MPIN and TOTP go straight to Angel and are never stored.
      </p>
    </motion.form>
  );
}
