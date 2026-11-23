"use client";

import { useEffect, useState } from "react";

type Status = { state: "loading" } | { state: "ok"; time: string; db: string } | { state: "error" };

export function ApiStatus() {
  const [status, setStatus] = useState<Status>({ state: "loading" });

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { time_ist: string; db: string }) =>
        setStatus({ state: "ok", time: d.time_ist, db: d.db }),
      )
      .catch(() => setStatus({ state: "error" }));
  }, []);

  if (status.state === "loading") return <p className="text-sm text-zinc-400">Checking API…</p>;
  if (status.state === "error")
    return <p className="text-sm text-red-500">API unreachable. Please try again shortly.</p>;
  return <p className="text-sm text-emerald-500">API OK · DB {status.db} · {status.time}</p>;
}
