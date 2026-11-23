/** Map real epoch times to fractional bar positions (logical indexes) and back.

Inside the loaded bars we interpolate between neighbours; outside we extrapolate with the
typical bar step, so drawings can start before the data or reach into the future.
*/

/** Typical gap between bars (median of the last 50 gaps). */
export function barStep(times: number[]): number {
  if (times.length < 2) return 86400;
  const gaps: number[] = [];
  for (let i = Math.max(1, times.length - 50); i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] || 86400;
}

export function timeToLogical(times: number[], t: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  if (t <= times[0]) return (t - times[0]) / step;
  if (t >= times[n - 1]) return n - 1 + (t - times[n - 1]) / step;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo + (t - times[lo]) / (times[hi] - times[lo]);
}

export function logicalToTime(times: number[], l: number, step: number): number {
  const n = times.length;
  if (!n) return 0;
  if (l <= 0) return Math.round(times[0] + l * step);
  if (l >= n - 1) return Math.round(times[n - 1] + (l - (n - 1)) * step);
  const i = Math.floor(l);
  return Math.round(times[i] + (l - i) * (times[i + 1] - times[i]));
}
