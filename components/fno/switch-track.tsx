/** The sliding part of a switch; the button around it carries the state. */
export function Track({ on }: { on: boolean }) {
  return (
    <i className={`relative h-[22px] w-[38px] flex-none rounded-full transition-colors ${on ? "bg-f-up" : "bg-f-ln2"}`} aria-hidden>
      <i className={`absolute top-[3px] size-4 rounded-full bg-[#fff] transition-all ${on ? "left-[19px]" : "left-[3px]"}`} />
    </i>
  );
}
