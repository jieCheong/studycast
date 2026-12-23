# Interactive tutor lessons

The tutor stores up to six validated passages per grounded turn. The zero-based passage index within the saved turn identifies a segment. The legacy studio player, MP3 generation and download paths are unchanged.

Authenticated clients post `{"index":0}` to `/api/courses/:course/conversations/:chat/turns/:turn/segments`. The response contains base64 MP3 in `audio`. The service checks course, conversation, current source version, chunk and quote before reading the cache and again before committing new narration. Cache entries are scoped by user, course, model, voice and text. They are deleted with their originating turn. Concurrent generation of the same segment returns 409 while its 40-second lease is active. Retry only that segment. A new speech request reserves at least 20,000 microdollars (default 25,000 via NARRATION_RESERVE_MICROS) against the tutor daily limit and RPM. Configure reserves according to provider pricing. Cached playback does not reserve again.

Follow-ups post the learner's question to the existing turns endpoint with `lesson: {turnId, index}` and the segment's source filter. The server resolves the citation. The browser keeps the interrupted playhead and uses actual media duration for proportional simulation timing. There are no word-level timestamps. Browser voice recognition and speech synthesis are optional and may involve browser vendor services.

The server selects a closed set of read-only course tools using English intent patterns. It never runs model-provided code. At most seven distinct calls can run, with one shared course snapshot, one retrieval and one answer or visualization completion. Audio planning prepares a manifest. Synthesis only starts on playback. Successful turns store tool names, elapsed milliseconds, question and serialized output token counts, evidence count and reserved cost. These are application measurements, not provider billing totals.

## Offline browser check

From the repository root in PowerShell with the existing Chrome and Playwright setup:

```powershell
$env:VITE_API_URL='http://127.0.0.1:4189'
node_modules\.bin\vite.cmd build
node scripts/studio-qa.mjs
```

The script intercepts requests locally, uses the existing WAV fixture for media timing and saves lesson and narrated screenshots under test-results. It does not exercise live speech recognition, synthesis quality or paid providers.
