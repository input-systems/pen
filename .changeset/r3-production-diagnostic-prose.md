---
"@input/pen-core": patch
"@input/pen-dom": patch
---

Production artifacts now strip two kinds of diagnostic prose that escaped CH5. The malformed-op reasons (`PEN_APPLY_004`, such as "splice-text requires from <= to") were built in a validator rather than in the diagnostic literal; that validator is tagged `@diagnosticProse`, so in production its message is the code, like every other diagnostic. The clipboard fallback diagnostics (`clipboard-invalid-payload`, `clipboard-unknown-version`) went through a positional helper; they are now passed as diagnostic literals. Default artifacts keep the prose. This saves about 0.4 KB gzip of an editing bundle.

Breaking: no
