"use client";

import { motion } from "motion/react";
import { useState, type FormEvent } from "react";

import { ASK_KEY_FLAG } from "@/components/auth/key-banner";
import { useSession, type Me } from "@/components/auth/session";

async function readError(
  res: Response,
): Promise<{ code: string; message: string }> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string };
    };
    if (body.error?.message)
      return { code: body.error.code ?? "", message: body.error.message };
  } catch {}
  return { code: "", message: "Login failed. Please try again." };
}

const inputCls =
  "mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900/60 px-3 py-2 outline-none transition-colors focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20";

function askKeyFlag(): boolean {
  try {
    return typeof window !== "undefined" && sessionStorage.getItem(ASK_KEY_FLAG) === "1";
  } catch {
    return false;
  }
}

export function LoginForm() {
  const { signedIn } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // shown on the first login (server asks) or when the user wants to change it
  // "Change SmartAPI key" on the key banner sends the user here with the key field open
  const [askKey, setAskKey] = useState(askKeyFlag);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError(null);
    const apiKey = String(data.get("api_key") ?? "").trim();
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_code: String(data.get("client_code") ?? "").trim(),
          mpin: String(data.get("mpin") ?? ""),
          totp: String(data.get("totp") ?? ""),
          ...(apiKey ? { api_key: apiKey } : {}),
        }),
      });
      if (!res.ok) {
        const err = await readError(res);
        if (err.code === "api_key_required") setAskKey(true);
        setError(err.message);
        (form.elements.namedItem("totp") as HTMLInputElement).value = "";
        return;
      }
      form.reset();
      setAskKey(false);
      try {
        sessionStorage.removeItem(ASK_KEY_FLAG);
      } catch {}
      signedIn((await res.json()) as Me);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.form
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut", delay: 0.2 }}
      method="post"
      action="/api/auth/login"
      onSubmit={submit}
      className="relative flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-6 text-left shadow-2xl shadow-emerald-950/40 backdrop-blur"
    >
      <div className="mb-1">
        <h2 className="text-lg font-semibold">Login with Angel One</h2>
        <p className="text-xs text-zinc-500">
          Only allowlisted client codes can sign in.
        </p>
      </div>
      <label className="text-sm">
        Angel client code
        <input
          name="client_code"
          required
          autoComplete="username"
          className={inputCls}
        />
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
      {askKey ? (
        <label className="text-sm">
          Your SmartAPI key
          <input
            name="api_key"
            type="password"
            required
            pattern="[A-Za-z0-9-]{6,64}"
            autoComplete="off"
            spellCheck={false}
            className={inputCls}
          />
          <span className="mt-1 block text-xs text-zinc-500">
            Create your own app at{" "}
            <a
              href="https://smartapi.angelone.in"
              target="_blank"
              rel="noreferrer"
              className="text-emerald-400 underline"
            >
              smartapi.angelone.in
            </a>
            . Asked once, stored encrypted.
          </span>
        </label>
      ) : (
        <button
          type="button"
          onClick={() => setAskKey(true)}
          className="self-start text-xs text-zinc-400 underline hover:text-zinc-200"
        >
          New or changed SmartAPI key?
        </button>
      )}
      {error && (
        <motion.p
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          className="text-sm text-red-400"
        >
          {error}
        </motion.p>
      )}
      <motion.button
        type="submit"
        disabled={busy}
        whileHover={{ scale: busy ? 1 : 1.02 }}
        whileTap={{ scale: 0.98 }}
        className="mt-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2.5 font-medium on-accent shadow-lg shadow-emerald-500/20 disabled:opacity-60"
      >
        {busy ? "Logging in…" : "Login"}
      </motion.button>
      <p className="text-xs text-zinc-500">
        MPIN and TOTP go straight to Angel and are never stored.
      </p>
    </motion.form>
  );
}
