const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2023-10-01" -> "Oct 2023". String-based so no timezone shift. */
export function formatMonth(iso: string | null): string {
  if (!iso) return "N/A";
  const [y, m] = iso.split("-");
  const mi = Number(m) - 1;
  return MONTHS[mi] ? `${MONTHS[mi]} ${y}` : iso;
}

/** "2023-10-15" -> "Oct 15, 2023". */
export function formatDate(iso: string | null): string {
  if (!iso) return "N/A";
  const [y, m, d] = iso.slice(0, 10).split("-");
  const mi = Number(m) - 1;
  if (!MONTHS[mi] || !d) return iso;
  return `${MONTHS[mi]} ${Number(d)}, ${y}`;
}

export function formatNumber(n: number | null): string {
  return n == null ? "N/A" : n.toLocaleString("en-US");
}

export function rating(n: number | null): string {
  return n == null ? "N/A" : String(n);
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

/** "$87,500". */
export function formatUsd(n: number): string {
  return usd.format(n);
}

/** "$14.3M", for indicative totals where precision would mislead. */
export function formatUsdShort(n: number): string {
  return usdCompact.format(n);
}
