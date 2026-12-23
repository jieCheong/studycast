import type { Span } from "./chunking";
// Custom YouTube transcript fetcher using the InnerTube API.
// Tries multiple client configurations so that if one is bot-checked or
// returns no captions, the next one is attempted automatically.

const INNERTUBE_URL = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";

interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

interface InnerTubeClient {
  clientName: string;
  clientVersion: string;
  userAgent: string;
  extraContext?: Record<string, string>;
}

// Ordered from least-commonly-bot-checked to fallback.
// IOS is first because YouTube rarely challenges it with bot detection.
const INNERTUBE_CLIENTS: InnerTubeClient[] = [
  {
    clientName: "IOS",
    clientVersion: "20.10.4",
    userAgent:
      "com.google.ios.youtube/20.10.4 (iPhone14,5; U; CPU iOS 18_3_2 like Mac OS X)",
    extraContext: {
      deviceModel: "iPhone14,5",
      osVersion: "18.3.2.22D82",
      osName: "iPhone",
    },
  },
  {
    clientName: "TVHTML5",
    clientVersion: "7.20240201.00.00",
    userAgent:
      "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/538.1 (KHTML, like Gecko) Version/6.0 TV Safari/538.1",
  },
  {
    clientName: "ANDROID",
    clientVersion: "20.10.38",
    userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
  },
  {
    clientName: "WEB",
    clientVersion: "2.20240101.00.00",
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  },
];

export class YouTubeTranscriptError extends Error {
  constructor(
    message: string,
    public readonly code: "NO_CAPTIONS" | "VIDEO_UNAVAILABLE" | "NETWORK_ERROR"
  ) {
    super(message);
    this.name = "YouTubeTranscriptError";
  }
}

export async function fetchYouTubeTranscript(
  videoId: string,
  preferredLang?: string, spans?: Span[]
): Promise<string> {
  const errors: string[] = [];

  for (const client of INNERTUBE_CLIENTS) {
    try {
      const text = await fetchWithClient(videoId, client, preferredLang, spans);
      if (text) return text;
      // null means no captions with this client — try the next one
    } catch (err) {
      if (err instanceof YouTubeTranscriptError && err.code === "VIDEO_UNAVAILABLE") {
        throw err; // Genuinely private or deleted — no point retrying
      }
      errors.push(`${client.clientName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new YouTubeTranscriptError(
    `No captions found after trying ${INNERTUBE_CLIENTS.length} clients. Details: ${errors.join(" | ")}`,
    "NO_CAPTIONS"
  );
}

async function fetchWithClient(
  videoId: string,
  client: InnerTubeClient,
  preferredLang?: string, spans?: Span[]
): Promise<string | null> {
  let response: Response;
  try {
    response = await fetch(INNERTUBE_URL, {
      signal: AbortSignal.timeout(20000),
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": client.userAgent,
        Accept: "*/*",
        "Accept-Language": "en-US,en;q=0.9",
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: client.clientName,
            clientVersion: client.clientVersion,
            hl: "en",
            gl: "US",
            ...client.extraContext,
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
  } catch (err) {
    throw new YouTubeTranscriptError(
      `Network error reaching YouTube: ${err instanceof Error ? err.message : String(err)}`,
      "NETWORK_ERROR"
    );
  }

  if (!response.ok) return null;

  let data: {
    playabilityStatus?: { status?: string; reason?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
  };
  try {
    data = await response.json() as typeof data;
  } catch {
    return null;
  }

  const status: string | undefined = data?.playabilityStatus?.status;
  const reason: string = data?.playabilityStatus?.reason ?? "";

  if (status === "ERROR") {
    // Video deleted, taken down, or doesn't exist — no client will help
    throw new YouTubeTranscriptError(`Video unavailable: ${reason}`, "VIDEO_UNAVAILABLE");
  }

  if (status === "LOGIN_REQUIRED") {
    // A private video says "This video is private." — that is genuinely unavailable.
    // A bot-check says "Sign in to confirm you're not a bot" — try another client.
    if (reason.toLowerCase().includes("private")) {
      throw new YouTubeTranscriptError("This video is private.", "VIDEO_UNAVAILABLE");
    }
    // Bot check or age gate — return null to try the next client
    return null;
  }

  // UNPLAYABLE, CONTENT_CHECK_REQUIRED, etc. — try the next client
  if (status && status !== "OK") {
    return null;
  }

  const captionTracks: CaptionTrack[] =
    data?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];

  if (captionTracks.length === 0) return null;

  // Track selection: preferred lang → English manual → English auto → first available
  let track: CaptionTrack | undefined;
  if (preferredLang) {
    track = captionTracks.find((t) => t.languageCode === preferredLang);
    if (!track) return null;
  } else {
    track =
      captionTracks.find((t) => t.languageCode === "en" && !t.kind) ||
      captionTracks.find((t) => t.languageCode === "en") ||
      captionTracks.find((t) => t.languageCode?.startsWith("en")) ||
      captionTracks[0];
  }

  if (!track?.baseUrl) return null;

  // Guard against SSRF — transcript URLs must come from YouTube
  try {
    const url = new URL(track.baseUrl);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".youtube.com")) return null;
  } catch {
    return null;
  }

  let transcriptResponse: Response;
  try {
    transcriptResponse = await fetch(track.baseUrl, {
      redirect: "error", signal: AbortSignal.timeout(20000),
      headers: {
        "User-Agent": client.userAgent,
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
  } catch {
    return null;
  }

  if (!transcriptResponse.ok) return null;

  const xml = await transcriptResponse.text();
  if (!xml) return null;

  return parseTranscriptXml(xml, spans);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) =>
      String.fromCodePoint(parseInt(dec, 10))
    );
}

export function parseTranscriptXml(xml:string, spans?:Span[]):string {
  let text="";
  for (const m of xml.matchAll(/<(p|text)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const value=decodeHtmlEntities(m[3].replace(/<[^>]+>/g,"")).replace(/\s+/g," ").trim();
    if (!value) continue;
    if (text) text+=" ";
    const start=text.length;
    text+=value;
    const classic=m[1]==="text";
    const attributes = new Map<string,string>();
    for (const attr of m[2].matchAll(/\s+([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      attributes.set(attr[1],attr[2] ?? attr[3]);
    }
    const milliseconds = (name:string) => {
      const raw=attributes.get(name);
      if (!raw || !/^\d+(?:\.\d+)?$/.test(raw)) return undefined;
      const ms=Number(raw)*(classic?1000:1);
      return Number.isFinite(ms) ? ms : undefined;
    };
    const startMs=milliseconds(classic?"start":"t");
    const duration=milliseconds(classic?"dur":"d");
    if (startMs!==undefined) {
      spans?.push({start,end:text.length,startMs,endMs:duration===undefined?undefined:startMs+duration});
    }
  }
  return text;
}
