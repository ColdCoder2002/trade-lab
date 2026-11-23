import type { Metadata } from "next";

import { SectorsView } from "../ui/sectors-view";

export const metadata: Metadata = { title: "Sectors · Trade-Lab" };

export default function SectorsPage() {
  return <SectorsView />;
}
