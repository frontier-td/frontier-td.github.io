export function formatCredits(n: number): string {
  return `£${Math.round(n).toLocaleString('en-GB')}`;
}

export function exploredPercentLabel(count: number, total: number): string {
  if (total <= 0) return '0%';
  return `${Math.round((count / total) * 100)}%`;
}

export function formatMultiplier(n: number, digits = 2): string {
  return `${n.toFixed(digits)}×`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-GB');
}

export function formatPercent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

export function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}
