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
