/**
 * How the meters write what they show: shares as percentages, amounts of memory and
 * rates of the network in the units a person reads them in.
 */

const UNITS = ["B", "K", "M", "G", "T"] as const;

/** A share from 0 to 1 as a whole percentage: `31%`. */
export function percent(share: number): string {
  return `${Math.round(Math.min(Math.max(share, 0), 1) * 100)}%`;
}

/** An amount of bytes in the largest unit it is at least one of, as `11.2G`. */
export function bytes(count: number, suffix = ""): string {
  let value = Math.max(count, 0);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 || unit === 0 ? 0 : 1;
  return `${value.toFixed(digits)}${UNITS[unit]}${suffix}`;
}

/** Memory used of the whole, as the top bar shows it: `11.2 / 32G`. */
export function usedOfTotal(used: number, total: number): string {
  const whole = bytes(total);
  const unit = whole.replace(/[\d.]/g, "");
  const scale = 1024 ** UNITS.indexOf(unit as (typeof UNITS)[number]);
  const part = used / scale;
  return `${part.toFixed(part >= 100 ? 0 : 1)} / ${whole}`;
}

/** A rate of the network in bytes a second, as `2.1 MB/s`. */
export function rate(bytesPerSecond: number): string {
  let value = Math.max(bytesPerSecond, 0);
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}
