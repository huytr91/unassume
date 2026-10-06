# Unassume

**AI keeps inventing requirements you never approved.**  
Unassume makes it **ask before it builds** — then answers in-app **or** exports a verified prompt for Claude, ChatGPT, Gemini, Cursor, Codex.

[![Gold set](https://github.com/huytr91/unassume/actions/workflows/gold.yml/badge.svg)](https://github.com/huytr91/unassume/actions/workflows/gold.yml)
![License](https://img.shields.io/badge/license-MIT-blue)
![Node](https://img.shields.io/badge/node-%3E%3D20-green)
![BYOK](https://img.shields.io/badge/BYOK-local%20app-orange)
![Model-first](https://img.shields.io/badge/interview-model--first-purple)

---

## The problem

LLMs are great at replying. They are bad at asking the right questions.

You type:

> Build me a customer management app.

Raw Claude / ChatGPT / Gemini often answers:

> Sure — PostgreSQL, Google login, multi-tenant, React…

You never approved those. You still inherit them.

Copy-pasting a “better prompt” into another tab every time is also friction. Unassume is built to sit **in front of** (and later **inside**) the AI apps you already use.

---

## The fix

**Unassume is the clarify → verify → generate layer** before an agent builds.

1. You paste a vague brief  
2. **Model-first interview** — the model proposes clarifying questions; local rules keep them meta (no domain quiz) and ≤4  
3. You confirm facts  
4. You get an **in-app answer** **plus** a one-click **portable prompt** for any other AI  

Optional: use a **smaller/faster model to ask**, a **stronger model to answer**.

![Unassume flow — interview → verified brief → portable prompt](docs/images/unassume-flow.png)

---

## Who it is for

**PMs, founders, and developers** who use Claude / ChatGPT / Gemini / Cursor / Codex to prototype apps, write specs, or ship features — and are tired of AI inventing scope.

Not an agent builder (Dify / Crew). Not a chatbot wrapper.  
**The missing step between a vague prompt and actual building.**

---

## Use it where your AI already lives (roadmap)

Today: local web app (BYOK) → clarify → answer **or** copy portable prompt.

**Designed to become a thin extension / connector** so you do not keep exporting prompts by hand:

| Target | Idea |
| --- | --- |
| ChatGPT / Claude.ai / Gemini | Browser extension: capture the draft → Unassume interview → inject verified brief back into the chat |
| Cursor / VS Code | Side panel or slash-command: clarify the task before Agent/Composer runs |
| OpenAI / Anthropic / OpenRouter apps | Deep link / SDK: `unassume://clarify?…` or embed the portable-prompt schema |

Fork / customize the interview + portable-prompt schema for your stack — save the round-trip of “write here → copy → paste there.”  
Schema today: [`schemas/portable-prompt.schema.json`](schemas/portable-prompt.schema.json)

Contributions welcome for the first extension adapters.

---

## Why this is different

| Typical LLM chat | Unassume |
| --- | --- |
| Invents missing requirements | Asks before it builds |
| One opaque reply | Answer + verified portable prompt |
| Template questions only | **Model-first** questions + local safety filter |
| Cloud memory / training risk | Local app, BYOK, ★ hints stay on **this device** |

- **CLEAR gate** — deterministic “is the brief clear?” rules (CI: `npm run test:gold`)  
- **Anti subject-quiz** — clarifies *your* brief, does not quiz domain trivia  
- **Dual-model option** — clarify model ≠ answer model  
- **Works with** Claude, ChatGPT, Gemini, Cursor, Codex, OpenRouter, Ollama, …

---

## Proof (offline benchmark)

Maintainer seed + hard ambiguity set — plans must interview, must not quiz, must hit golden meta slots:

| Batch | Result |
| --- | --- |
| B01–B28 | 26× Unassume wins avoid-assumption · 2× tie (ordinary Q&A) |
| H01–H20 | **20/20** golden-slot PASS (hotel, ads, legal, OCR, DB cleanup, …) |
| Everyday-50 | **50/50** ordinary vs clarify |
| System-build-50 | **50/50** ambiguity / golden slots / ≤4 Q |
| Sample50 combined | **100/100** (`npm run test:sample50`) |
| Gold CI | **27/27** CLEAR / plan / anti-quiz / ordinary / merge |

Public JSON: [`benchmark/results/`](benchmark/results/) · write-up [`benchmark/BENCHMARK.md`](benchmark/BENCHMARK.md) · cases [`benchmark/cases/`](benchmark/cases/)

---

## Before / after (same request)

**Request:** `Build me a customer management app.`

| | Raw chat | Unassume |
| --- | --- | --- |
| What happens | Invents Postgres, Google login, multi-tenant, React | Asks who users are, what “customer” means, login?, data, who can edit |
| Risk | You ship guesses you never approved | You only ship what you confirmed |
| Output | One opaque answer | Answer **+** portable prompt |

### Sample portable prompt (verified)

```text
Execute the brief below. Use only confirmed items. Do not invent.

OBJECTIVE
Build a CRM for small retail shops

CONFIRMED REQUIREMENTS
- Users: shop owner + 1–2 staff
- Customer: walk-in + phone contacts (no self-serve portal)
- Auth: staff login only
- Platform: web app
- Output: MVP schema + screens list

CONSTRAINTS
- Use only confirmed facts.

INSTRUCTIONS TO DOWNSTREAM AI
- Use only CONFIRMED REQUIREMENTS. Do not invent figures, sources, or side-effects.
```

Machine-readable: [`schemas/examples/portable-prompt.verified.json`](schemas/examples/portable-prompt.verified.json)

---

## Try it (local, ~30 seconds)

**Node.js 20+** · or double-click `start-unassume.bat` on Windows.

```bash
cd web
npm install
npm run dev
```

Open [http://127.0.0.1:3500](http://127.0.0.1:3500) → connect a provider (bring your own key) → paste a vague brief.

In **Kết nối model** you can pick:

- **Model trả lời** — generates the answer  
- **Model làm rõ** (optional) — runs the interview (Call A)

Then copy **Prompt mang đi** into Claude / ChatGPT / Gemini / Cursor — or keep the answer in Unassume.

```text
vague request → model-first interview → VERIFIED BRIEF → answer and/or paste into any AI
```

---

## Privacy (BYOK)

- **Remember connection (default on):** key stored **plaintext in `localStorage` on this device** so you do not reconnect every visit. Never uploaded by Unassume. Server binds **`127.0.0.1` only** + CSP.  
- Untick Remember → key lives in the tab session only.  
- Personal ★ hints stay on-device; injection-like values are filtered before ★ / verified briefs.  
- No cloud telemetry for product training.

---

## Tests

```bash
cd web
npm run test:gold         # CLEAR / plan / anti-quiz / ordinary (CI)
npm run test:compare      # offline Unassume vs raw (all case files)
npm run test:sample50     # everyday-50 + system-build-50 → benchmark/results/*-latest.json
npm run test:everyday50   # 50 everyday situations only
npm run test:system50     # 50 system-build situations only
npm run test:compare -- --file=hard-ambiguity-20.json
npm run test:live -- --model qwen2.5:3b --limit 4   # Ollama live interview + answer
```

---

## Integrate / dig deeper

- Portable prompt schema: [`schemas/portable-prompt.schema.json`](schemas/portable-prompt.schema.json)  
- Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · SPEC: [`docs/SPEC.md`](docs/SPEC.md)  
- Launch copy (headlines + social posts): [`docs/LAUNCH_COPY.md`](docs/LAUNCH_COPY.md)

```text
web/          UI + local API (port 3500)
benchmark/    Seed + hard cases + human rubric
schemas/      Portable prompt JSON Schema
```

---

## Contributing

```bash
cd web
npm run test:gold
npm run test:compare
npm run build
```

Extension / deep-link adapters for ChatGPT, Claude, Cursor, and similar apps are explicitly in scope — open an issue or PR if you are building one.

---

## License

[MIT](LICENSE)
