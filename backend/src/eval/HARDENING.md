# Isolated release checks

Run from the repository root with dependencies installed and the baseline ports free. Use a clean shell without provider keys or connection overrides. The baseline guard rejects conflicting endpoints. The legacy check creates a randomly named database only within the disposable cluster. Stopping this compose project discards its temporary storage.

```powershell
docker compose -f compose.test.yml up -d --wait
Set-Location backend
npm run test:migrate
npm run test:legacy
$env:LOG_LEVEL='silent'
npm run eval:offline
npm run eval:cost
npm test -- --maxWorkers=1
npm run build
npm run lint
Set-Location ..
docker compose -f compose.test.yml stop
```

The retrieval, throughput and pipeline-latency package commands now run bounded isolated tests. The original provider and seeding scripts stay blocked. The cost command only calculates the proposed evaluation budget. Earlier real-provider measurements in this directory cover different workloads.

## Local observations

PostgreSQL 16.14 with pgvector and Redis on loopback. Tests use in-process HTTP against the mounted Express app, real signup, login, JWT verification, SQL and conversation routes. Source evidence is seeded. Speech, embeddings, generation and object storage are mocked. No production traffic, mobile device, CDN or network latency is represented.

* All 17 migrations ran, with two tenants inserted after migration nine. Four uploads, two in-progress jobs, two complete outputs, two legacy vectors and expired reset records exercised the upgrade. The runner checks canonical source IDs, preserved transcripts and audio keys, legacy indexing state and inactive recovery credentials. Review duplicate chunk/output keys and inconsistent ownership before a larger rehearsal.
* Two separate PostgreSQL sessions verified advisory lock contention across commit and release on disconnect. Pipeline workers need direct or session-pooled connections. Transaction pooling can move the lock and unlock onto different sessions. An unsuccessful unlock now discards the client.
* One learner, 16 chunks, one warmup then 40 GETs in batches of eight per endpoint. Before the read-only snapshot change the course and practice p95 values were 67 and 181 ms. With the change the final run measured 49 and 45 ms, respectively, with 212 practice reads/s. Practice p95 varied from 45 to 234 ms across runs. A separate regression proves reads can complete during a conflicting learner write lock. This is stronger evidence than the noisy latency difference. The graph snapshot still reads and hashes source chunks on each practice read.
* Eight independent mock audio jobs in two batches of four took 98–124 ms in the direct pipeline harness. This excludes queue delivery and real provider costs. The separate BullMQ test replaced a stalled worker, injected one storage failure and completed on attempt three after 2.63–2.70 seconds, generating speech once.
* On 16 positive questions, vector-only Recall@5, MRR and nDCG were 0.5625, 0.4271 and 0.4620. Hybrid scored 1.0000, 0.8490 and 0.8870. Both abstained on all four negatives. Hash vectors and paragraph-level labels are offline fixtures. Exact quote matches do not establish entailment. Two unsupported claims and two unsupported graph edges passed structural checks. Four visual configuration checks and four mocked rubric replays cover validation behavior.
* Twelve routing labels yielded eight exact matches with rules and eleven with illustrative hand-written model responses. Replay tests exercise the parser and scorer only. No model accuracy conclusion follows.

## Controls and remaining checks

Rules remain the default. Setting TUTOR_ROUTING to model adds one budget reservation and at most one 2.5-second, 128-output-token selection call. Invalid selections and exhausted planner budget fall back to rules. Explicit simulation actions and lesson follow-ups bypass selection. A plan cannot supply tenant identifiers. Model selection does not authorize operations.

The [9B verification report](GROUNDING.md) supersedes the earlier evaluation workload and grounding results. The live evaluation command is separate and requires explicit approval, a dedicated STUDYCAST_EVAL_KEY, STUDYCAST_EVAL_APPROVAL set to approved-32-fixtures and STUDYCAST_EVAL_USD set to 0.01 in a clean non-test shell. It only submits fixed synthetic fixtures to the configured-in-code OpenAI endpoint. No retries or redirects. It now scores eight held-out cases each for routing, retrieval, grounding and grading. It does not measure end-to-end generation quality. At $0.15 per million input tokens and $0.60 per million output tokens for GPT-4o mini, 32 requests budgeted at 1,024 input and 128 output tokens each cost up to an estimated $0.0073728. Recheck [model pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini) before approval. Verify a provider-side budget separately.

Use a trusted CA for production PostgreSQL. Supply NODE_EXTRA_CA_CERTS when required and omit SSL URL overrides. Confirm deployment-specific certificate validation, proxy trust, secret rotation history, backup restore and external provider throttling in staging. Source archival preserves history and object references. Define retention and a reference-aware orphan cleanup policy before enabling automated deletion. Never expire objects solely by age while historical jobs still reference them.
