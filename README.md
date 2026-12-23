<div align="center">

# StudyCast 2.0

**[Try the standalone demo](https://studycast-livid.vercel.app/demo) · [Home](https://studycast-livid.vercel.app)**

Explore plate tectonics through a sample tutor conversation, simulations, a knowledge graph, practice questions and a prerecorded audio lesson. No account is required.

[![Live App](https://img.shields.io/badge/Live%20App-studycast--livid.vercel.app-6D5EF8?style=flat-square&logo=vercel&logoColor=white)](https://studycast-livid.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-6D5EF8?style=flat-square)](LICENSE)
[![React](https://img.shields.io/badge/React-18-6D5EF8?style=flat-square&logo=react&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-6D5EF8?style=flat-square&logo=typescript&logoColor=white)](package.json)
[![Node.js](https://img.shields.io/badge/Node.js-Express-6D5EF8?style=flat-square&logo=node.js&logoColor=white)](backend/package.json)
[![PostgreSQL](https://img.shields.io/badge/Postgres-pgvector-6D5EF8?style=flat-square&logo=postgresql&logoColor=white)](#tech-stack)
[![Redis](https://img.shields.io/badge/Redis-BullMQ-6D5EF8?style=flat-square&logo=redis&logoColor=white)](#tech-stack)

</div>

<br/>

## Public portfolio demo

Vercel serves a static build with `VITE_PORTFOLIO=true` set in `vercel.json`. Tutor answers and citations come from a synthetic course. The simulations run locally, and practice updates mastery estimates from your answers in memory. Reloading resets practice. Account access, uploads and live generation are offline.

To run the same demo locally, use Node.js 22.x, run `npm ci --include=dev`, set `VITE_PORTFOLIO=true` in your shell and run `npm run dev`. Open [the local demo](http://localhost:8080/demo). No API credentials, database, queue or cloud storage are required.

## Full-stack application

The repository also includes the authenticated dashboard, course and source management, source-grounded tutor with conversation history, visualizations, knowledge graphs, adaptive practice and audio generation. These services are separate from the public demo. The architecture and development instructions below describe the full stack.

### Earlier full-stack screenshots

<table>
<tr>
<td width="45%"><img src="docs/screenshots/mobile-landing.png" alt="Landing page on mobile" width="100%"/></td>
<td width="55%" valign="middle">

**Landing — mobile**

The landing screen leads with the core pitch — turning study material into podcast-style audio — behind a single primary action. Built mobile-first, since the actual use case (listening while walking, commuting, or at the gym) happens on a phone, not a desktop.

</td>
</tr>
<tr>
<td width="45%"><img src="docs/screenshots/mobile-audio-ready.png" alt="Generated audio player on mobile" width="100%"/></td>
<td width="55%" valign="middle">

**Audio ready — mobile**

Once a job finishes, the player, playback-speed control, and MP3 download are available immediately, with the full transcript scrollable underneath. This particular result was generated directly from a YouTube URL — no PDF involved.

</td>
</tr>
<tr>
<td width="45%"><img src="docs/screenshots/desktop-landing.png" alt="Landing page and How it works section on desktop" width="100%"/></td>
<td width="55%" valign="middle">

**Landing — desktop**

The desktop view adds the three-step flow — Upload, Customize, Listen — so the product is legible from a single screenshot, not just after clicking around.

</td>
</tr>
<tr>
<td width="45%"><img src="docs/screenshots/desktop-create.png" alt="Create Study Audio configuration panel" width="100%"/></td>
<td width="55%" valign="middle">

**Create Study Audio**

This is where a job actually gets configured: source file, study mode (e.g. Understanding vs. exam prep), language, target length, and voice style — which configure the script and speech synthesis. Past generations are listed below for quick re-access.

</td>
</tr>
<tr>
<td width="45%"><img src="docs/screenshots/desktop-audio-ready.png" alt="Generated audio and transcript on desktop" width="100%"/></td>
<td width="55%" valign="middle">

**Audio + transcript — desktop**

The result view pairs the generated audio — with speed control and MP3 download — against the full transcript below it, so narration can be checked against the source material at a glance.

</td>
</tr>
</table>

<br/>

## Full-stack ingestion and audio

1. The API buffers PDF, PPTX, DOCX, MP4, MOV or WebM uploads (25 MB server limit) and writes them to S3. Only playback uses presigned links.
2. File and YouTube submissions schedule independent ingestion. The worker runs OfficeParser, Whisper or caption retrieval, stores the complete extraction within configured limits, and publishes a verified index. Audio requests wait for ingestion.
3. POST /api/jobs returns 202 once PostgreSQL commits the job and quota reservation. A worker reconciles unfinished jobs to BullMQ. The dashboard saves the pending submission before POST, then polls one request at a time and resumes after a refresh.
4. The worker embeds chunks, takes an ordered prefix within an estimated 12,000-token budget, requests a GPT-4o-mini script and synthesizes MP3 segments with TTS. Voice applies to speech synthesis.
5. POST /api/ask retrieves up to five chunks from one owned upload. It abstains when the best cosine similarity (1 minus distance) is below 0.2, equivalent to distance above 0.8. The prompt requests grounded answers. The historical retrieval evaluation does not establish answer faithfulness or calibrate abstention.

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query |
| **Backend** | Node.js, Express, TypeScript |
| **Database** | PostgreSQL (Neon) with `pgvector` + HNSW indexing |
| **Queue / Cache** | Redis, BullMQ |
| **AI / ML** | OpenAI Whisper (ASR), GPT-4o-mini, OpenAI TTS, OpenAI Embeddings |
| **Storage** | AWS S3 (presigned URLs) |
| **Mobile** | Capacitor (Android) |
| **Infra** | Docker, Railway, Vercel, GitHub Actions CI |
| **Observability** | Sentry, Pino structured logging |
| **Testing** | Vitest, mocked AI provider calls, CI-integrated Postgres service container |

## Reproduce the offline baseline

Use Node 22, npm 10 and a local Docker engine with Compose v2. From the repository root, use a clean shell with no database, Redis, JWT, PG, AWS, OpenAI, Gemini or Sentry settings exported. No environment files or provider accounts are required.

~~~sh
npm ci
npm --prefix backend ci
docker compose -f compose.test.yml up --wait --no-recreate
npm --prefix backend run test:migrate
npm --prefix backend test
npm --prefix backend run build
npm --prefix backend run lint
npm test
npm run build
npm run lint
~~~

The separate studycast-baseline project uses temporary storage and binds PostgreSQL/pgvector to loopback port 55432 and Redis to 56379 (DB 15). Reserve both ports for these containers. Stop them with `docker compose -f compose.test.yml stop`. Stopping discards test data. Run the migration command again after restarting. Never use the development migration command for tests.

Backend Vitest ignores dotenv files and rejects conflicting exported settings. The migration runner uses the same fixed test database. The DOCX smoke test uses real parsing, vector persistence and script context selection with simulated embeddings, chat, speech bytes and S3. It does not validate playable audio, real provider quality or queue delivery. The reliability suite also tests duplicate BullMQ delivery, real stalled-worker recovery and simulated outages with isolated Redis. Legacy tests mostly exercise SQL, library calls and mocks directly. Root lint includes backend files and also checks the frontend and shared configuration.

See [isolated hardening checks](backend/src/eval/HARDENING.md) for the full HTTP suite, legacy upgrade rehearsal, offline benchmarks and proposed provider budget.

## Full-stack development

Unset `VITE_PORTFOLIO` or set it to `false` for local full-stack development. Keep the public Vercel build in portfolio mode.

Use the example files as templates for new local configurations. Preserve existing files and check their targets first. For a local frontend, set VITE_API_URL to an empty string in .env.local and run npm run dev (port 8080, /api proxy to port 3001). For an independently configured development backend, supply a dedicated development database, Redis and JWT secret in backend/.env. From backend run npm run migrate:up, npm run dev and npm run worker in separate steps. The normal app uses real service clients and generation may incur charges. Test mocks apply only to Vitest.

## Courses and reusable sources

Apply migration 1797600000002 after the job migration, with prior API and worker processes drained. The forward-only backfill gives every historical upload a same-ID logical source at version 1. It leaves jobs, files, outputs and chunks in place. No course or provider work is created. Legacy uploads are visible under Uncategorized. Choose Index source to verify and rebuild them before search. For legacy files the worker reads the original. A potentially truncated legacy extraction without a recoverable original requires a new version.

The authenticated dashboard's Courses and sources panel manages courses, membership and indexing without audio. A logical source may appear in several courses. Each version has an immutable upload ID. Repeating identical file bytes or the same YouTube video ID for the same owner and target reuses the existing version. A changed file or different video ID with sourceId creates a new version. YouTube IDs represent snapshots, with no automatic caption refresh. File storage keys are scoped by user and SHA-256. An identical extracted-text hash allows reuse of embeddings from a ready version with matching model, chunker and text under the same account.

### Authenticated endpoints

| Method and path | Contract |
|---|---|
| GET /api/courses, GET /api/courses/:id | List owned courses or read one |
| POST /api/courses, PATCH /api/courses/:id | JSON title, 1 to 160 characters |
| DELETE /api/courses/:id | Archive the course, retain sources |
| GET /api/sources, GET /api/courses/:id/sources | List versions and active memberships |
| GET /api/sources/:sourceId | List versions of a logical source |
| PUT or DELETE /api/courses/:courseId/sources/:sourceId | Attach or detach all versions |
| POST /api/upload, POST /api/youtube | Multipart file or JSON youtubeUrl, optional sourceId. Returns uploadId, sourceId, version and status. New ingestion returns jobId. |
| GET /api/sources/versions/:uploadId | State, error, metadata, progress, hash and chunk count |
| POST /api/sources/versions/:uploadId/retry | Schedule legacy or failed indexing, coalesce active requests |
| DELETE /api/sources/:sourceId | Archive all versions. Returns 409 during active work. |
| POST /api/extract | Existing uploadId. Returns 202 when scheduled, extracted text when ready. |
| POST /api/jobs | Existing audio settings and uploadId, optionally Idempotency-Key |
| POST /api/search, POST /api/ask | Existing single-upload request, 422 before ready. Evidence includes location. |

Course removal only clears membership. Archival hides sources from indexing, audio submission, search and Q&A. It preserves historical playback and storage. There is no physical purge. Do not treat archive as erasure.

### Index publication and limits

Ingestion uses the existing worker, retry budget, advisory locks and durable dispatch. One active ingest job is allowed per upload. It consumes no audio reservation. A terminal failure releases any dependent queued audio reservation. Retry ingestion explicitly before starting a new generation. Partial vectors are retained for recovery and excluded from retrieval.

SOURCE_MAX_BYTES defaults to 26214400 for file uploads, SOURCE_MAX_CHARS to 500000 UTF-16 code units and SOURCE_MAX_CHUNKS to 2000. Set the same values on the API and worker. Oversized sources are rejected rather than shortened. Parsing and transcription still require memory before the text check. Indexing uses cl100k_base token counts, with paragraph, line, sentence and word boundaries. Offsets are zero-based, end-exclusive positions in stored extracted text. Only matched parser headings, page or slide metadata and recorded transcript timings are attached. Scanned or image-only files may have no readable text. Audio still uses a bounded excerpt of the complete index.

## Audio job reliability

Apply migration 1797600000001 before starting the new API and worker. Drain older workers first. The migration stops on duplicate (upload_id, chunk_index) pairs, duplicate job outputs or inconsistent ownership. Resolve conflicts separately after reviewing the data. It never chooses a winner or deletes existing rows. The worker requires a direct or session-pooled PostgreSQL connection for session advisory locks. Transaction pooling is unsupported.

- Send Idempotency-Key (1?128 letters, digits or . _ : -) with POST /api/jobs. The same user, key and settings return the same job, even after failure. Changing settings with the same key returns 409. Omitting the key preserves the legacy behavior of creating a new job. A deliberate new generation needs a new key.
- Jobs reserve a daily slot under the account row lock. Queued, processing and retrying jobs hold the slot. Completion consumes it and terminal failure releases it. Usage is assigned to the submission date in the database timezone. A broker outage retains the reservation.
- The jobs table doubles as the durable outbox. The worker checks once per second and claims up to 50 due rows for 30 seconds. Every unfinished row becomes eligible again. The PostgreSQL UUID is the BullMQ ID. Queue history is transient. PostgreSQL is authoritative for status, stage and progress.
- Transient processing failures get up to three started attempts, including interrupted attempts. Normal retry delays are two and four seconds. Permanent input errors fail immediately. Redis dispatch failures do not consume processing attempts. SIGINT and SIGTERM drain work with a 90-second shutdown deadline.
- One worker at a time processes an upload. Matching chunks, verified scripts and fully synthesized MP3s are reused. Temporary audio occupies PostgreSQL storage until publication or terminal failure. The output row and completion are published atomically in PostgreSQL after S3 accepts the deterministic object key. An interruption before a checkpoint can repeat provider work or an object write. All speech segments must finish before the audio checkpoint.
- The dashboard tracks one pending generation per user in browser storage. It backs off transient errors up to 30 seconds. Audio recovery starts when the upload returns and the browser saves the submission. Cleared browser storage, another device and interrupted pre-job uploads are outside this recovery path.

## Authentication configuration

Apply the auth-recovery migration before starting the updated API. Set JWT_SECRET to a private, randomly generated value of at least 32 bytes. Existing HS256 bearer tokens retain their seven-day lifetime until the account password is reset. Never use the disposable testing key outside tests.

Recovery is optional. Leave all three RESET settings blank to return 503 for every recovery request. To enable it, set RESET_APP_ORIGIN to the HTTPS web origin (no trailing slash), RESET_MAIL_URL to a trusted HTTPS endpoint, and RESET_MAIL_KEY to its bearer credential. The gateway accepts a JSON POST with to and resetUrl and must return 2xx within ten seconds. Keep mail payloads and credentials out of gateway logs. Partial or invalid settings prevent startup. Tests use mocked delivery only.

Requests are acknowledged before account lookup. Delivery runs in the API process and can be interrupted by a restart. Each new link replaces the previous one and expires after one hour. Existing legacy reset links are invalid. Login and recovery rate limits use per-process memory and assume the configured proxy topology. The test runner rejects exported mail settings.

## Historical evaluation

The [retrieval report](backend/src/eval/RESULTS.md) measures 42 questions scoped to known uploads. [Latency](backend/src/eval/PIPELINE_RESULTS.md) separates queue acknowledgment from completion and uses pre-extracted text. [Throughput](backend/src/eval/THROUGHPUT_RESULTS.md) uses concurrency 10 versus the normal worker's 1. [Cost](backend/src/eval/COST_RESULTS.md) reflects historical one-minute samples and pricing. These are archived results. All four report-writing scripts and the embedding seed script fail closed before loading clients because they can use live services or modify data. Use the offline suite above.

## Roadmap

- [ ] Google Play production rollout, following closed testing
- [ ] Payment tier for usage beyond the free-generation limit

## License

MIT — see [LICENSE](LICENSE).

---

<div align="center">

Built by [**jieCheong**](https://github.com/jieCheong)

</div>
