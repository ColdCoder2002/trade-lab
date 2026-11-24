const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Display only: values stay as exact decimal strings from the API.
export function money(value: string | number): string {
  return inr.format(Number(value));
}

export function signed(value: string | number): string {
  const n = Number(value);
  return `${n >= 0 ? "+" : "-"}${inr.format(Math.abs(n))}`;
}

/** "₹1,351.00", or with sign: "+₹866.52" / "-₹4,024.75". */
export function rupees(value: string | number, withSign = false): string {
  const n = Number(value);
  const sign = n < 0 ? "-" : withSign ? "+" : "";
  return `${sign}₹${inr.format(Math.abs(n))}`;
}

/** Compact ₹ for chart axes: 1158400 -> "₹11.58L", 23400000 -> "₹2.34Cr". */
export function shortRupees(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)}L`;
  return `${sign}₹${inr.format(Math.round(a)).replace(".00", "")}`;
}
