/** What happens to an open position at 3:15 PM. */
export function ProductTag({ product }: { product: string }) {
  const day = product === "MIS";
  return (
    <span className={`whitespace-nowrap rounded-[5px] border border-current px-1.5 text-[10.5px] font-bold leading-[1.5] ${day ? "text-f-day" : "text-f-nite"}`} data-testid="product-tag">
      {day ? "Closes 3:15 PM" : "Overnight"}
    </span>
  );
}
