"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { useState } from "react";

import { ApiError } from "@/lib/api";
import { KeyBanner } from "@/components/auth/key-banner";
import { SessionProvider } from "@/components/auth/session";
import { SearchProvider } from "@/components/layout/search-palette";
import { ThemeProvider } from "@/components/layout/theme";
import { TicketProvider } from "@/components/paper/ticket-provider";
import { ToastProvider } from "@/components/paper/toasts";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // Auth and input errors will not fix themselves; network blips might.
            retry: (count, err) =>
              count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
          },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ThemeProvider>
          <SessionProvider>
            <KeyBanner />
            <SearchProvider>
              <ToastProvider>
                <TicketProvider>{children}</TicketProvider>
              </ToastProvider>
            </SearchProvider>
          </SessionProvider>
        </ThemeProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}
