# Benchmark results (public)

Machine-readable offline plan checks for the sample-50 suites.

| File | Suite | Latest score |
| --- | --- | --- |
| [`compare-everyday-50-latest.json`](compare-everyday-50-latest.json) | Everyday Q&A (50) | **50/50** |
| [`compare-system-build-50-latest.json`](compare-system-build-50-latest.json) | System / AI / data / product build (50) | **50/50** |

Re-run (writes `*-latest.json` + stamped copy):

```bash
cd web
npm run test:sample50
# or
npm run test:everyday50
npm run test:system50
```

Each JSON includes: `passRate`, `byCategory`, per-case `checks` (`interviewOk`, `quizOk`, `slotOk`, `progressiveOk`), and planned slots/questions.

**Note:** This is the **offline planner** gate (ordinary vs interview, anti-quiz, golden slots, ≤4 questions). Live Call A / answer generation is `npm run test:live` (needs Ollama or BYOK).
