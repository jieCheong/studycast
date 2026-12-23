import { useEffect, useRef, useState } from "react";
import { Download, Pause, Play, RotateCcw, RotateCw } from "lucide-react";
import { motion } from "framer-motion";
import { clock, peaks } from "./signal";

function useWave(url: string) {
  const [bars, set] = useState<number[]>([]);
  useEffect(() => {
    const ac = new AbortController();
    set([]);
    async function decode() {
      // Bound memory for decoded PCM. Large tracks keep their native seek control.
      const res = await fetch(url, { signal: ac.signal });
      const bytes = Number(res.headers.get("Content-Length"));
      if (!res.ok || !bytes || bytes > 6000000) {
        await res.body?.cancel();
        return;
      }
      const data = await res.arrayBuffer();
      if (ac.signal.aborted) return;
      const ctx = new OfflineAudioContext(1, 1, 8000);
      const audio = await ctx.decodeAudioData(data);
      if (!ac.signal.aborted) set(peaks(audio.getChannelData(0), 72));
    }
    if (typeof OfflineAudioContext !== "undefined")
      decode().catch(() => {
        if (!ac.signal.aborted) set([]);
      });
    return () => ac.abort();
  }, [url]);
  return bars;
}
export default function Player({
  url,
  storageKey,
  mini = false,
  playRequest = 0,
  onPlayChange,
  onRefresh,
}: {
  url: string;
  storageKey?: string;
  mini?: boolean;
  playRequest?: number;
  onPlayChange?: (playing: boolean) => void;
  onRefresh?: () => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false),
    [time, setTime] = useState(0),
    [duration, setDuration] = useState(0),
    [speed, setSpeed] = useState(1),
    [failed, setFailed] = useState(false);
  const bars = useWave(url);
  useEffect(() => {
    if (playRequest)
      ref.current?.play().catch(() => {
        /* A browser may require an explicit tap. */
      });
  }, [playRequest]);
  const seek = (n: number) => {
    if (ref.current && duration)
      ref.current.currentTime = Math.max(0, Math.min(duration, n));
  };
  function save(el: HTMLAudioElement) {
    if (storageKey)
      localStorage.setItem(
        storageKey,
        String(el.ended ? 0 : Math.floor(el.currentTime)),
      );
  }
  const status = (value: boolean) => {
    setPlaying(value);
    onPlayChange?.(value);
  };
  return (
    <div className={"deck " + (mini ? "mini" : "")}>
      <audio
        ref={ref}
        src={url}
        preload="metadata"
        onError={() => setFailed(true)}
        onLoadedMetadata={({ currentTarget: a }) => {
          setDuration(Number.isFinite(a.duration) ? a.duration : 0);
          const pos = storageKey ? Number(localStorage.getItem(storageKey)) : 0;
          if (pos > 0 && pos < a.duration) a.currentTime = pos;
        }}
        onPlay={() => status(true)}
        onPause={({ currentTarget: a }) => {
          save(a);
          status(false);
        }}
        onEnded={({ currentTarget: a }) => save(a)}
        onTimeUpdate={({ currentTarget: a }) => {
          setTime(a.currentTime);
          if (Math.floor(time) !== Math.floor(a.currentTime)) save(a);
        }}
      />
      <button
        aria-label="Back 10 seconds"
        className="icon jump"
        onClick={() => seek(time - 10)}
      >
        <RotateCcw />
      </button>
      <motion.button
        whileTap={{ scale: 0.91 }}
        className="play"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() =>
          playing
            ? ref.current?.pause()
            : ref.current?.play().catch((e) => {
                if (e.name !== "NotAllowedError") setFailed(true);
              })
        }
      >
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </motion.button>
      <button
        aria-label="Forward 10 seconds"
        className="icon jump"
        onClick={() => seek(time + 10)}
      >
        <RotateCw />
      </button>
      {failed ? (
        <button
          className="link grow"
          onClick={() => {
            setFailed(false);
            onRefresh?.();
            ref.current?.load();
          }}
        >
          Audio unavailable · Retry
        </button>
      ) : (
        <div className="track">
          <div className="wave">
            {bars.map((b, i) => (
              <i
                key={i}
                style={{
                  height: Math.max(6, 100 * b ** 0.8) + "%",
                  background:
                    i / bars.length < time / duration
                      ? "var(--violet)"
                      : undefined,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            aria-label="Seek"
            aria-valuetext={clock(time)}
            className={bars.length ? "has-wave" : ""}
            min={0}
            max={duration}
            value={time}
            step=".1"
            onChange={(e) => seek(+e.target.value)}
          />
          <div className="times">
            <span>{clock(time)}</span>
            <span>{clock(duration)}</span>
          </div>
        </div>
      )}
      <select
        aria-label="Playback speed"
        value={speed}
        onChange={(e) => {
          setSpeed(+e.target.value);
          ref.current.playbackRate = +e.target.value;
        }}
      >
        {[0.75, 1, 1.25, 1.5, 1.75, 2].map((n) => (
          <option value={n} key={n}>
            {n}×
          </option>
        ))}
      </select>
      {storageKey && (
        <a
          href={url}
          download
          target="_blank"
          rel="noreferrer"
          aria-label="Download audio"
          className="icon"
          onClick={async (e) => {
            e.preventDefault();
            try {
              const res = await fetch(url);
              if (!res.ok) throw Error();
              const a = document.createElement("a");
              a.href = URL.createObjectURL(await res.blob());
              a.download = "StudyCast.mp3";
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            } catch {
              window.open(url, "_blank", "noopener");
            }
          }}
        >
          <Download />
        </a>
      )}
    </div>
  );
}
