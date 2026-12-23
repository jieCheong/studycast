export function clock(t: number) {
  const n = Number.isFinite(t) ? Math.floor(Math.max(0, t)) : 0;
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
export function peaks(samples: Float32Array, count: number) {
  const bars = Array.from({ length: count }, (_, i) => {
    let peak = 0;
    for (
      let j = Math.floor((i * samples.length) / count);
      j < Math.floor(((i + 1) * samples.length) / count);
      j++
    )
      peak = Math.max(peak, Math.abs(samples[j]));
    return peak;
  });
  const max = Math.max(...bars) || 1;
  return bars.map((v) => v / max);
}
