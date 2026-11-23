import type { Metadata } from "next";

import { WatchlistView } from "../ui/watchlist-view";

export const metadata: Metadata = { title: "Watchlist · Trade-Lab" };

export default function WatchlistPage() {
  return <WatchlistView />;
}
