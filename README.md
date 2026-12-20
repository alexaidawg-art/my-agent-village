# My Agent Village

A playable, local-first top-down 16-bit SNES / pixel-RPG village for Alex's AI agents. You are the Chief Human Officer. Atlas, your Chief of Staff, follows you, phones the right director, and brings finished work back for review.

The village follows Tristen O'Brien's 7-step Agent Village blueprint: world, chief of staff, directors, movement, real jobs, talking and meetings, and human guardrails.

## Quickstart

```bash
npm install
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173).

Production:

```bash
npm start
```

No API keys are required. The village runs in a smart local mode at $0. Optional OpenAI-compatible or Ollama brains:

```bash
# OpenAI-compatible
export OPENAI_API_KEY=...
export OPENAI_BASE_URL=https://api.openai.com/v1   # optional
export OPENAI_MODEL=gpt-4o-mini                    # optional

# Local Ollama
export OLLAMA_HOST=http://127.0.0.1:11434
export OLLAMA_MODEL=llama3.2
```

Never commit keys. The server reads them from the environment only.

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
| Double-tap M or Summon Atlas | Call the Chief of Staff |
| Ask Atlas to fetch / bring a director | That director runs over |
| To-do | Delegate a plain-English task |
| Call meeting | Seat all 6 directors in Town Hall |
| Hire / Org | Org chart, help requests, interviews |
| Mask | Green walkable / red blocked overlay |

## The village

Central Town Square with an animated fountain, lanterns, trees, and cobble paths to every front door:

1. **Town Hall** — north center, long meeting table, Alex's head chair, 6 director seats
2. **Project Zeus** — livestream studio, ring light, holographic CRT sign
3. **Gadget Grove** — Shopify tech storefront, neon awning, crates
4. **KDP / Canva Ebooks** — publishing studio, open book and easel
5. **Research** — observatory / library, telescope dome
6. **Play Store Games** — arcade studio, gamepad marquee
7. **Marketing** — broadcast and growth studio, satellite dish

Each director has a real folder:

```
agents/<slug>/persona.md
agents/<slug>/memory.md
```

Completed tasks append takeaways to that director's `memory.md`.

## Org chart

Alex → Atlas → 6 directors → yellow-vest workers (one starter worker per director). Directors can request help. Alex interviews a candidate in Town Hall and, on hire, a new yellow-vest worker appears in that building.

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
- **Tests** (`tests/`): paths from the square to all 7 doors, routing, and guardrails

```bash
npm test
npm run typecheck
npm run build
```

## Local mode

If no LLM environment variables are set, directors still produce Deliverable Cards from the task, persona, and memory files. Chat stays in character with short local replies. That keeps the village playable offline and free.
