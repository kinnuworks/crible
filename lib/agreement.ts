// Agreement between two raters (founder vs agent, or model A vs model B) on yes/no labels.
// Raw agreement alone is inflated when most candidates are excluded, so we also report
// Cohen's kappa, prevalence-adjusted kappa (PABAK) and Gwet's AC1, and a 95% interval.

export type Pair = [boolean, boolean];

export function agreementStats(pairs: Pair[]) {
  const n = pairs.length;
  if (n === 0) return { n, raw: NaN, kappa: NaN, pabak: NaN, ac1: NaN };
  const a = pairs.filter(([x, y]) => x && y).length;
  const d = pairs.filter(([x, y]) => !x && !y).length;
  const p1 = pairs.filter(([x]) => x).length / n;
  const p2 = pairs.filter(([, y]) => y).length / n;
  const po = (a + d) / n;
  const pe = p1 * p2 + (1 - p1) * (1 - p2);
  const kappa = pe === 1 ? (po === 1 ? 1 : 0) : (po - pe) / (1 - pe);
  const pabak = 2 * po - 1;
  const pi = (p1 + p2) / 2;
  const peAc1 = 2 * pi * (1 - pi);
  const ac1 = peAc1 === 1 ? 1 : (po - peAc1) / (1 - peAc1);
  return { n, raw: po, kappa, pabak, ac1 };
}

/** Wilson 95% interval for k of n. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [NaN, NaN];
  const p = k / n, den = 1 + z * z / n;
  const centre = (p + z * z / (2 * n)) / den;
  const half = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Seeded bootstrap 95% interval of a statistic over resampled pairs. */
export function bootstrapInterval(pairs: Pair[], stat: (p: Pair[]) => number, reps = 2000, seed = 7): [number, number] {
  if (pairs.length === 0) return [NaN, NaN];
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const vals: number[] = [];
  for (let r = 0; r < reps; r++) {
    const sample: Pair[] = [];
    for (let i = 0; i < pairs.length; i++) sample.push(pairs[Math.floor(rand() * pairs.length)]);
    const v = stat(sample);
    if (!isNaN(v)) vals.push(v);
  }
  vals.sort((x, y) => x - y);
  return [vals[Math.floor(0.025 * vals.length)], vals[Math.floor(0.975 * vals.length) - 1]];
}
