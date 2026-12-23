# Course tutor

The workspace uses bearer-authenticated requests under `/api/courses/:course/conversations`. GET lists conversations, POST accepts a title, and GET, PATCH and DELETE on `/:chat` resume, rename and delete. History displays the last 100 completed turns. Deleting a conversation cascades to its turns. Archived courses are inaccessible. Historical answers retain quoted excerpts and version identifiers even when a source is subsequently detached. Only currently eligible citations can inform a new answer.

POST `/:chat/turns` accepts `{question, sourceIds?}`. Omit the stable source IDs or send an empty array to search the course. Explicit filters must all be eligible. Latest versions must be ready and have a complete matching index. The NDJSON contract in `../tutor/contract.ts` defines stage, delta, done and error events. Each delta is a provisional, quote-checked passage. Replace provisional output with the committed turn on done. Discard it and reload history after an error or disconnect. A lost final frame can follow a successful commit. Check history before manually retrying.

## Operating limits

- Each question allows 1,800 characters and 480 cl100k tokens. At most four prior turns with identical filters and current evidence are considered. The history budget is 1,400 tokens, prompt content is capped at 6,400 and model output at 900. Tokenizer accounting is approximate across models.
- `TUTOR_SEARCH` defaults to hybrid. Use `vector` for semantic search alone. `TUTOR_DISTANCE` defaults to 0.65 cosine distance. Hybrid fuses the top 40 per channel using reciprocal ranks with constant 60. `TUTOR_RERANK=coverage` enables lexical reranking. The default preserves fused order. Up to six passages are checked for evidence. Weak matches need corroborating question terms.
- `TUTOR_RPM` defaults to 12 per user per database clock minute. `TUTOR_DAILY_MICROS` defaults to 200000 and `TUTOR_RESERVE_MICROS` to 4000 microdollars per admitted attempt. These are configured budget estimates. Validate the reservation against provider pricing and model limits before live use. Cancellation, provider errors and abstention consume the reservation. The budget applies to course tutor turns only. The older single-upload API and audio jobs are separate.
- `TUTOR_TIMEOUT_MS` defaults to 45000 and cannot exceed it. A 60-second lease protects each conversation against overlapping turns. Keep reverse proxy buffering off for NDJSON. Disconnects propagate cancellation to provider calls.

## Offline evaluation

With the isolated baseline services running, run `node baseline.cjs` from backend, then `node_modules/.bin/vitest run --maxWorkers=1 src/eval/tutor.test.ts --disableConsoleIntercept`. The fixture uses the existing biology and algorithms texts and query wording. The labels in tutor-labels.json select zero-based nonempty paragraphs because the historical chunk boundaries differ. Two extra questions have no supporting evidence.

Deterministic hashed word counts stand in for embeddings. Both methods use the same pgvector database and candidates. Metrics use binary labels at five before the evidence gate. Citation validity tests exact IDs and excerpts built from gated candidates. Negative abstention counts empty evidence sets. Timings cover local query vector construction, database retrieval and ranking only. The small fixture was used for tuning and is unsuitable for claims about generalization, entailment, real model quality or production latency. Historical benchmark artifacts are unchanged.
