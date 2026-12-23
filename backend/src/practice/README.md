# Practice and learning estimates

A practice item targets one current, cited course graph concept. Each generation creates an immutable question version within that learner's course. Only the public prompt, format, choices, version, difficulty and concept ID are sent before submission. The latest unanswered version can be resumed. Source eligibility and the stored quote are checked again before committing a grade. Historical attempts remain in course accuracy after a source is detached. Priorities and graph estimates refer to active concepts.

## Grading

Multiple choice masks a term from a verified excerpt and uses other concepts as distractors. Short answers use an extractive reference answer and one to three required verbatim criteria. Normalized exact matches pass without an AI grading call. Otherwise the grader must return one ordered check per criterion and cite student text for every pass. All checks must pass. A valid excerpt alone does not guarantee semantic correctness. Sorting traces replay the visualization engine, counting only operations that change the array. Input lengths are 4, 6 and 8. Requested changes are the first, second or third where available.

The question ID is the attempt's idempotency key. A unique attempt row and mastery update commit in the same learner-locked transaction. Submitting again returns the original grade. A short-lived lease prevents concurrent AI grading. Question issuance and non-exact rubric grading share tutor request and spending reservations. Errors do not count as attempts.

## Bayesian Knowledge Tracing

The starting probability of mastery is 0.20, the probability of guessing correctly is 0.20, slip probability is 0.10 and learning probability is 0.10. These are fixed illustrative parameters, not empirically calibrated for individual formats. They are shared across difficulties. No forgetting term is applied. An unattempted concept has no displayed estimate.

For prior p, set k = p × 0.90 and u = (1 − p) × 0.20 after a correct response. For an incorrect response use k = p × 0.10 and u = (1 − p) × 0.80. The posterior is k / (k + u). The next estimate is posterior + (1 − posterior) × 0.10. Measured accuracy is correct attempts divided by recorded attempts.

## Selection and spacing

A miss resets the streak and makes a concept immediately due. Consecutive correct answers schedule reviews at 1, 3, 7, 14, then 30 days from submission. Difficulty is easy below 45% estimated mastery, medium below 80%, and hard otherwise. A direct prerequisite below 70% deprioritizes its dependent. Due or new concepts receive two priority points, plus 1 − p for weakness and days overdue divided by 14 clamped to −1 through 1. Blocked concepts lose ten points. Ties use label order. Explicit trace practice restricts candidates to supported algorithms. Reviewing early is allowed.
