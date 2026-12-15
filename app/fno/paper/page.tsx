import type { Metadata } from "next";

import { FnoPaperView } from "@/components/fno/book/paper-view";

export const metadata: Metadata = { title: "F&O paper · Trade-Lab" };

export default function FnoPaperPage() {
  return <FnoPaperView />;
}
