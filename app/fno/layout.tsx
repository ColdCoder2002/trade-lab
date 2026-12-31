import { Inter, JetBrains_Mono } from "next/font/google";

import { CallHits } from "@/components/fno/calls/hits";
import { FnoBar } from "@/components/fno/shell/fno-bar";

const sans = Inter({ variable: "--font-fno-sans", subsets: ["latin"], weight: ["400", "500", "600", "700", "800"] });
const mono = JetBrains_Mono({ variable: "--font-fno-mono", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export default function FnoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`fno-root ${sans.variable} ${mono.variable} flex min-h-dvh flex-1 flex-col bg-f-bg font-fsans text-f-tx`}>
      <CallHits>
        <FnoBar />
        {children}
      </CallHits>
    </div>
  );
}
