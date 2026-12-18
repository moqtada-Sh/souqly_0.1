/**
 * A tiny trend line from in-memory samples (the health page polls every 5 s). Plain SVG: no chart library on this
 * page. One series, 2px line, a dot on the newest sample; `step` draws counters as steps (they only move in jumps).
 * Decorative: the value next to it carries the meaning, so it is hidden from assistive tech.
 */
export function Sparkline({ values, step = false, className = 'h-8 w-[120px]' }: { values: number[]; step?: boolean; className?: string }) {
  const W = 120;
  const H = 32;
  const P = 3;
  if (values.length < 2) return <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => P + (i / (values.length - 1)) * (W - 2 * P);
  const y = (v: number) => (max === min ? H / 2 : H - P - ((v - min) / span) * (H - 2 * P));
  let d = `M${x(0)},${y(values[0]!)}`;
  for (let i = 1; i < values.length; i++) d += step ? `H${x(i)}V${y(values[i]!)}` : `L${x(i)},${y(values[i]!)}`;
  const last = values.length - 1;
  return (
    // SVG coordinates are not mirrored by the page direction: oldest sample on the left in both languages
    <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden="true">
      <path d={d} fill="none" stroke="var(--viz-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last]!)} r={3} fill="var(--viz-1)" stroke="hsl(var(--card))" strokeWidth={1.5} />
    </svg>
  );
}
