"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type Me = { client_code: string; name: string };
export type SessionState =
  | { kind: "loading" }
  | { kind: "guest" }
  | { kind: "user"; me: Me }
  | { kind: "error" };

type SessionValue = {
  state: SessionState;
  signedIn: (me: Me) => void;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<SessionState>({ kind: "loading" });

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (r) => {
        if (r.status === 401) return setState({ kind: "guest" });
        if (!r.ok) throw new Error(String(r.status));
        setState({ kind: "user", me: (await r.json()) as Me });
      })
      .catch(() => setState({ kind: "error" }));
  }, []);

  const signedIn = useCallback((me: Me) => setState({ kind: "user", me }), []);
  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setState({ kind: "guest" });
    }
  }, []);

  const value = useMemo(() => ({ state, signedIn, logout }), [state, signedIn, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
