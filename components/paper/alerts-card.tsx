"use client";

/** Telegram alerts: link this account to a Telegram chat and pick which alerts to get. */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Card } from "@/components/auth/require-login";
import { endpoints } from "@/lib/api";
import type { AlertKind, TelegramLink } from "@/lib/paper/types";

const KINDS: { id: AlertKind; label: string }[] = [
  { id: "fills", label: "Order fills" },
  { id: "stops", label: "Stop-loss / forced exits" },
  { id: "board", label: "Signal Board top 10 (evening)" },
  { id: "patterns", label: "Candle patterns on my watchlist" },
  { id: "auto", label: "Auto-trading orders" },
  { id: "system", label: "System warnings (owner)" },
];

export function AlertsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["telegram"], queryFn: endpoints.telegram });
  const [link, setLink] = useState<TelegramLink | null>(null);
  const set = (d: unknown) => qc.setQueryData(["telegram"], d);
  const make = useMutation({ mutationFn: endpoints.telegramLink, onSuccess: setLink });
  const save = useMutation({ mutationFn: endpoints.telegramAlerts, onSuccess: set });
  const unlink = useMutation({ mutationFn: endpoints.telegramUnlink, onSuccess: set });
  const t = q.data;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Telegram alerts</p>
        {t && (
          <span className={`rounded-full px-2 py-0.5 text-[11px] ${t.linked ? "bg-emerald-500/15 text-emerald-400" : "bg-zinc-800 text-zinc-400"}`}>
            {t.linked ? "Linked" : "Not linked"}
          </span>
        )}
      </div>
      {!t ? (
        <p className="mt-2 text-xs text-zinc-500">Loading…</p>
      ) : !t.configured ? (
        <p className="mt-2 text-xs text-zinc-500">The Telegram bot is not set up on the server yet.</p>
      ) : t.linked ? (
        <>
          <p className="mt-1 text-xs text-zinc-500">Choose what comes to your Telegram:</p>
          <ul className="mt-2 space-y-1.5">
            {KINDS.filter((k) => t.kinds.includes(k.id)).map((k) => (
              <li key={k.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={t.alerts.includes(k.id)}
                    onChange={(e) => save.mutate(e.target.checked ? [...t.alerts, k.id] : t.alerts.filter((x) => x !== k.id))}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  {k.label}
                </label>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => unlink.mutate()} className="mt-3 text-xs text-red-400 hover:underline">
            Unlink Telegram
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-xs text-zinc-500">Get fills, stop-loss hits and the evening signal list on your phone.</p>
          {link ? (
            <div className="mt-3 space-y-2 text-sm">
              {link.url && (
                <a href={link.url} target="_blank" rel="noopener" className="block rounded-lg bg-sky-600 px-3 py-2 text-center font-medium on-accent hover:bg-sky-500">
                  Open the bot in Telegram
                </a>
              )}
              <p className="text-xs text-zinc-400">
                or send <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-100">/start {link.code}</code> to {t.bot ? `@${t.bot}` : "the bot"} (valid 15 minutes), then come back.
              </p>
              <button type="button" onClick={() => void q.refetch()} className="text-xs text-sky-400 hover:underline">
                I sent it, check again
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => make.mutate()} disabled={make.isPending} className="mt-3 w-full rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium on-accent hover:bg-sky-500">
              Link Telegram
            </button>
          )}
        </>
      )}
    </Card>
  );
}
