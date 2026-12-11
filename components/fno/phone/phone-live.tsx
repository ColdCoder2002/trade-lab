"use client";

import type { LiveProps } from "@/components/fno/live/desktop";
import { PhoneChain } from "@/components/fno/phone/chain";
import { PhoneNiftyChart, PhoneOptionChart } from "@/components/fno/phone/charts";
import { PhoneHome } from "@/components/fno/phone/home";
import { PhoneNifty } from "@/components/fno/phone/nifty";
import { PhoneOrder } from "@/components/fno/phone/order-page";
import { useFnoChart } from "@/hooks/use-fno-live";
import type { PhoneView } from "@/lib/fno/phone";

/** The phone F&O screens; the URL holds which one is open, so Back works. */
export function PhoneLive(props: LiveProps & { view: PhoneView; go: (v: PhoneView, replace?: boolean) => void; back: () => void }) {
  const { snap, view, go, back, updatedAt, live } = props;
  const { bars } = useFnoChart(snap.index_token, Number(snap.spot.ltp), updatedAt, live);
  switch (view.name) {
    case "home":
      return <PhoneHome snap={snap} tab={view.tab} bars={bars} paper={props.paper} go={go} />;
    case "nifty":
      return <PhoneNifty snap={snap} bars={bars} paper={props.paper} go={go} back={back} />;
    case "chain":
      return <PhoneChain {...props} />;
    case "chart":
      return view.token ? <PhoneOptionChart {...props} token={view.token} /> : <PhoneNiftyChart {...props} />;
    case "order":
      return <PhoneOrder key={`${view.token}-${view.action}`} snap={snap} token={view.token} action={view.action} paper={props.paper} go={go} back={back} />;
  }
}
