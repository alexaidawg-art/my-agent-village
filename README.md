# My Agent Village

A playable, local-first top-down 16-bit SNES / pixel-RPG village for Alex's AI agents. You are the Chief Human Officer. Grok Bot, your Chief of Staff, follows you, phones the right director, and brings finished work back for review.

The village follows Tristen O'Brien's 7-step Agent Village blueprint: world, chief of staff, directors, movement, real jobs, talking and meetings, and human guardrails.

## Quickstart

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173).

Production, including phone browsers:

```bash
npm start
```

`npm start` builds the frontend and serves `dist/` plus `/api/*` from one Node process. Tap the map to walk, and use the HUD buttons on a phone.

No API keys are required. The village runs in a smart local mode at $0. The HUD badge reads **Local mode · $0**.

To power every house with its assigned model, set one OpenRouter key:

```bash
cp .env.example .env
# put your key in OPENROUTER_API_KEY, then:
export OPENROUTER_API_KEY=your_key_here
npm run dev
```

When the key is present, the HUD badge reads **OpenRouter Live**. Chat replies and Deliverable Cards show which model answered. If OpenRouter is unreachable, the village falls back to local mode and the badge says so.

Default OpenRouter models:

| Agent | Default model | Override |
| --- | --- | --- |
| Grok Bot | `x-ai/grok-3-mini` | `OPENROUTER_MODEL_GROK_BOT` |
| ChatGPT / Project Zeus | `openai/gpt-4o-mini` | `OPENROUTER_MODEL_ZEUS` |
| Meta AI / Gadget Grove | `meta-llama/llama-3.3-70b-instruct` | `OPENROUTER_MODEL_GADGET` |
| Gemini + Canva / KDP | `google/gemini-2.5-flash` | `OPENROUTER_MODEL_KDP` |
| Perplexity / Research | `perplexity/sonar` | `OPENROUTER_MODEL_RESEARCH` |
| Claude / Play Store | `anthropic/claude-3.7-sonnet` | `OPENROUTER_MODEL_PLAY` |
| Zeely / Marketing | `openai/gpt-4o-mini` | `OPENROUTER_MODEL_MARKETING` |

Optional legacy OpenAI-compatible or Ollama settings still work when `OPENROUTER_API_KEY` is unset:

```bash
export OPENAI_API_KEY=...
export OPENAI_BASE_URL=https://api.openai.com/v1
export OLLAMA_HOST=http://127.0.0.1:11434
```

Never commit keys. The server reads them from the environment only and never sends them to the browser.

## Controls

| Input | Action |
| --- | --- |
| WASD / Arrow keys | Walk Alex |
| Shift | Run |
| Click / tap the map | Walk to that tile |
| Click a door or a HUD tab | Enter that building |
| Walk into a door and press Up, or click the door | Enter |
| Walk to the interior door and press Down | Leave |
| T or click a villager | Portrait chat |
| Double-tap M or Summon Grok Bot | Call the Chief of Staff |
| Ask Grok Bot to fetch / bring a director | That director runs over |
| To-do | Delegate a plain-English task |
| Call meeting | Seat all 6 directors in Town Hall |
| Hire / Org | Org chart, help requests, interviews |
| Mask | Green walkable / red blocked overlay |

## The village

Central Town Square with an animated fountain, lanterns, trees, and cobble paths to every front door:

1. **Town Hall** — north center, long meeting table, Alex's head chair, 6 director seats. Grok Bot works here as Chief of Staff.
2. **Project Zeus** — ChatGPT, AI livestream host, TikTok/YouTube scripts and live show ops
3. **Gadget Grove** — Meta AI, Shopify dropshipping, social commerce, Facebook/Instagram product angles
4. **KDP / Canva Ebooks** — Gemini + Canva, illustrated ebooks and recipe books
5. **Research** — Perplexity, cited live web, niche, and market research
6. **Play Store Games** — Claude, mobile game design, code, and Play Store prep
7. **Marketing** — Zeely, paid ad creatives, campaigns, and growth

Each director has a real folder:

```
agents/<slug>/persona.md
agents/<slug>/memory.md
```

Completed tasks append takeaways to that director's `memory.md`.

## Org chart

Alex → Grok Bot → 6 directors → yellow-vest workers (one starter worker per director).

| House | AI brain | Village identity |
| --- | --- | --- |
| Chief of Staff | Grok Bot | Follows Alex and routes work |
| Project Zeus | ChatGPT | Lumen Vale |
| Gadget Grove | Meta AI | Bolt Harlow |
| KDP / Canva Ebooks | Gemini + Canva | Quill Meridian |
| Research | Perplexity | Nova Ellison |
| Play Store Games | Claude | Pixel Rowan |
| Marketing | Zeely | Echo Brandt |

Directors can request help. Alex interviews a candidate in Town Hall and, on hire, a new yellow-vest worker appears in that building.

## Guardrails

These rules are enforced in code, not just prompt text:

- Emails always remain drafts and are never auto-sent
- No money or paid credits are spent without Alex's explicit approval
- No live publishing or posting without Alex's explicit approval
- Finished work always routes back to Alex for review

Blocked actions show **Blocked — Human Approval Required** and land in the Approvals panel.

## Architecture

- **Vite + TypeScript + HTML5 Canvas** client: town map, interiors, 12-pose chibi sprites, A* pathfinding, HUD
- **Local Node server** (`server/index.ts`): reads and writes agent markdown, tasks, approvals, and optional LLM calls
- **Shared logic** (`src/shared/`): map, walkability mask, pathfinding, task routing, guardrails
- **Tests** (`tests/`): paths from the square to all 7 doors, routing, guardrails, the official AI roster, and OpenRouter model selection

```bash
npm test
npm run typecheck
npm run build
```

## Local mode

If `OPENROUTER_API_KEY` is unset, directors still produce Deliverable Cards from the task, persona, and memory files. Chat stays in character with short local replies. That keeps the village playable offline and free.
