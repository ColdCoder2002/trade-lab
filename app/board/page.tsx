import type { Metadata } from "next";

import { BoardView } from "@/components/board/board-view";

export const metadata: Metadata = { title: "Signal Board · Trade-Lab" };

export default function BoardPage() {
  return <BoardView />;
}
