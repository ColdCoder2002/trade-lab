const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Display only: values stay as exact decimal strings from the API.
export function money(value: string | number): string {
  return inr.format(Number(value));
}

export function signed(value: string | number): string {
  const n = Number(value);
  return `${n >= 0 ? "+" : ""}${inr.format(n)}`;
}
