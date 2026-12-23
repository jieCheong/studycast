# StudyCast interactive lessons

Open `/demo/visuals` in the local Vite app for the offline gallery. It mounts outside the auth and tutor providers. The examples use local inputs, never send prompts, and don't save changes. To reproduce browser checks, build with `VITE_API_URL=http://127.0.0.1:4189`, then run `node scripts/studio-qa.mjs` from the repository root. Playwright serves the build and mocked HTTP responses in memory, blocking requests to other origins. Screenshots go to `test-results/`.

## Artifact contract

The course tutor's existing POST turns endpoint accepts a question and optional source IDs. For a follow-up, pass an action containing the originating turnId, an intent (visualize, explain, example), and optionally the current zero-based step and validated input configuration. The server looks up that turn inside the authenticated conversation, verifies current source eligibility and recomputes the frame. The browser cannot submit computed steps as part of an input.

The provider proposes one JSON object containing an explanation, evidence ID, exact quote and configuration. The citation validator resolves the uploaded version and chunk. Text and visual configuration are persisted in the same tutor turn. The turn ID is the artifact identity. Migration 1797600000004 adds a foreign key to the cited upload and a consistency check. Historical turns without a visual remain valid. Deleting the conversation deletes the turns. Reopening restores the original inputs. Playback and unsaved edits stay local.

## Bounds and extension

Version 1 accepts 1–16 integers between −99 and 99 for sorting or binary search. Binary search requires ascending values. BST uses up to ten unique keys. Graphs use zero-based nodes, at most ten nodes and twenty simple undirected edges with positive integer weights. Process diagrams follow two to eight labels appearing in order in the quote. Plots use linear, quadratic or sine functions with integer coefficients and a bounded symmetric domain. Execution stops at 512 frames. The renderer never evaluates code, HTML, math expressions or model-provided transitions.

To add a kind, extend the discriminated union, topic validator and prompt, deterministic engine, pseudocode, renderer registry, labeled fixtures and correctness tests together. Preserve previous version semantics for existing turns. Citation checks establish source identity and excerpt membership. They cannot establish semantic correctness or guarantee the model picked the best configuration.
