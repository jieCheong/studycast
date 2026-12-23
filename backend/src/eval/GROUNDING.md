# Milestone 9B verification

## Scope and outcome

The four known failures in tasks.json are development regressions. They were used to design the checks and are excluded from the live sample. All four failed before the change and pass after it.

| Evidence | Incorrect conclusion | Handling |
|---|---|---|
| Ice melts at 0 C under standard pressure | 40 C | Block the unsupported quantity before streaming |
| ATP stores energy | ATP is made only in sunlight | Block unsupported exclusivity |
| Learn loops before iteration analysis | Iteration analysis is a prerequisite for loops | Drop the reversed edge |
| RNA is related to DNA | DNA is a prerequisite for RNA | Drop the unsupported edge |

The tutor separately validates the source ID, version, contiguous quotation and recorded location. A structurally valid quote can still support the wrong claim. Exact complete statements use a local fast path. Unresolved paraphrases, including visualization claims, require one batched semantic check of up to six claims, 3,600 input tokens and 128 output tokens. This uses an additional tutor reservation only when needed. It has a five-second timeout, no retries and abstains on missing budget, invalid results or insufficient support. A rejected claim is never streamed. The verifier is probabilistic and its actual accuracy has not been measured. Historical tutor turns are not rewritten or retroactively verified.

Explicit directional evidence is required in both the cited quote and the source chunk for new and cached prerequisite edges. A limited set of English constructions is supported. The filter preserves concepts and can omit valid dependencies expressed indirectly or in other languages. Related edges remain subject to structural validation.

## Evaluation design

The separate held-out.json sample contains 32 synthetic cases, eight per category, created independently of the earlier 9A examples. No real student data is included. These are small engineering probes. Avoid tuning on them or claiming statistical generalization.

* Retrieval uses two candidate passages per query. Six questions have an answer and two have none. The offline check runs the application hybrid retriever with hash-vector fixtures and PostgreSQL full-text ranking, followed by the evidence filter. The live probe asks the model to select a passage or abstain. This is a reranking probe, not an embedding benchmark.
* Grounding tests entailment, reversal, negation and overstatement using the runtime verifier prompt. The live probe judges single pairs independently.
* Routing uses exact ordered tool lists. Compare the rules with the same eight live requests. The previous hand-written replay is excluded from model accuracy.
* Grading uses one criterion per short answer. A positive grade must provide a verbatim supporting excerpt. Actual grading correctness is scored separately from output shape.

## Measured offline results

On the isolated regression run, the hybrid retriever returned the correct first passage for 4/6 positive paired cases and abstained on 2/2 negatives. Median latency was 4.00 ms and p95 was 5.15 ms for eight searches, excluding fixture insertion. Rule routing matched 6/8, missing the indirect review and exercise requests. All eight rule evaluations together took about 0.09 ms. The earlier 16-positive corpus had Recall@5 of 0.5625 vector-only and 1.0 hybrid with 4/4 negative abstentions for both. Those different tasks and cutoffs cannot be compared as a time series.

Two valid paraphrases in the original development set were accepted with a mocked verifier, and the mocked rubric replay passed four checks. These results exercise application logic only. No live accuracy or latency result is available. The isolated evaluation credential was absent. Zero requests, zero provider tokens and $0.00 spent.

## Reproduction and limits

Follow the [isolated setup](HARDENING.md). From backend run `npm run eval:offline` and `npm run eval:cost`. The second command performs a local preflight only. The separate live command requires a dedicated evaluation key, explicit approval and an isolated environment. Never substitute app credentials.

At [GPT-4o mini pricing](https://developers.openai.com/api/docs/models/gpt-4o-mini) of $0.15/M input and $0.60/M output, each call reserves $0.0002304 before dispatch. A 900-byte combined prompt and payload ceiling leaves room for message framing in the 1,024 input-token reservation. The output limit is 128 tokens. The 32-call estimated upper bound is $0.0073728, below $0.01. The runner uses an exclusive local reservation ledger, flushes each reservation before network access, does not follow redirects or retry, and stops on transport or usage failures. Do not restart a partial run from another checkout or remove the ledger. Its scope is a single workspace. Provider-reported usage and estimated cost of completed responses are separate from reserved cost. A timeout could still be billable.
