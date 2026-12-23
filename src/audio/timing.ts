export function frameAt(time: number, duration: number, count: number) {
  return duration > 0 && Number.isFinite(duration)
    ? Math.max(0, Math.min(count - 1, Math.floor((time / duration) * count)))
    : 0;
}
export function interrupt(
  a: Pick<HTMLAudioElement, "currentTime" | "pause" | "play">,
) {
  const position = a.currentTime;
  a.pause();
  return () => {
    a.currentTime = position;
    return a.play();
  };
}
