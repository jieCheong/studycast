import { it, expect, vi } from "vitest";
import { frameAt, interrupt } from "../audio/timing";
it("maps measured time to bounded simulation frames", () => {
  expect(frameAt(4, 8, 10)).toBe(5);
  expect(frameAt(8, 8, 10)).toBe(9);
  expect(frameAt(0, NaN, 10)).toBe(0);
});
it("resumes the precise interrupted segment position", async () => {
  const a = { currentTime: 2.187, pause: vi.fn(), play: vi.fn() };
  const resume = interrupt(a);
  a.currentTime = 0;
  await resume();
  expect(a.currentTime).toBe(2.187);
  expect(a.pause).toHaveBeenCalledOnce();
  expect(a.play).toHaveBeenCalledOnce();
});
