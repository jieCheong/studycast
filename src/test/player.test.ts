import { expect, it } from "vitest";
import { peaks, clock } from "@/audio/signal";
it("preserves silence and measures the last sample", () => {
  expect(peaks(new Float32Array([0, 0, 0, -0.5]), 2)).toEqual([0, 1]);
  expect(peaks(new Float32Array(12), 2)).toEqual([0, 0]);
});
it("handles unavailable media duration and long lessons", () => {
  expect(clock(Infinity)).toBe("0:00");
  expect(clock(3601)).toBe("60:01");
});
