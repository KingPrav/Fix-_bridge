# Project rules: BridgeWatch MA (Grok Bot Hackathon, Bridges track)

## Stack (hard rule)
- **Never use Streamlit**, Dash, Gradio or any other Python UI framework. Do not suggest them, even as a fallback.
- Frontend: **Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui**. Vite + React is allowed only if Next.js is not an option; the same Tailwind + shadcn/ui rule applies.
- UI components come from shadcn/ui (`npx shadcn@latest add <component>`). Charts use the shadcn `chart` component (Recharts). No other component library.
- Data access runs on the server (route handlers or server components) with Node's built-in `node:sqlite`, opened **read-only**. No Python service.
- **No AI agent, chatbot or LLM API** (no xAI/Grok). The app is a data dashboard only. Workflows and crew agents are deterministic rule engines.
- **One exception for API keys: TomTom** (maps, traffic flow, routing for detours). The key lives only in `web/.env.local` as `TOMTOM_API_KEY`, is read on the server, and is never sent to the browser (proxy through route handlers). With no key, the app still works and says live data is off.

## Data (hard rule)
- The only data source is `data/bridges/` (from enlaye/grokathon). Do not use mock or invented data in the UI.
- Join key: `STRUCTURE_NUMBER_008`. In `derived_rating_history` join on `CURRENT_STRUCTURE_NUMBER_008`.
- Data from TomTom is the only outside data allowed. Label it "Live · TomTom" with its fetch time. Values computed by the traffic model (demand, capacity, queues, diversion) are labelled "Modelled".
- Anything from a `SIMULATED_*` file or `simulated_*` table must be labelled "Simulated" wherever it appears in the UI.
- Do not edit files under `data/`. Treat them as read-only inputs.
- **Engineer approvals are the only data the app writes.** They go to a separate SQLite file, `web/.data/approvals.sqlite` (git-ignored), and never to `bridges.sqlite`. Approval records are append-only: never update or delete a signed record; a revocation is a new record.

## Skills to use, by phase
| Phase | Use |
|---|---|
| Exploring or checking the data | `data:explore-data`, `data:sql-queries`, `data:validate-data` |
| Design system, layout, component choices | `ui-ux-pro-max` (run with `--design-system`, then `--stack nextjs` / `--stack shadcn`) |
| Any chart, KPI tile or map colouring | `dataviz` |
| Reading inspection report PDFs | `anthropic-skills:pdf` |
| Polishing a finished screen | `unslop` (after the screen works, never before) |
| UI copy | `humanizer:humanizer` |
| Running and checking the app | `run`, then the built-in browser to look at it |
| Before calling a phase done | `simplify`, `code-review`; `security-review` before deploying |

## UI rules
- No emoji as icons; use `lucide-react` (ships with shadcn).
- Condition colours (Good / Fair / Poor) must pass 4.5:1 contrast and always carry a text label, never colour alone.
- One accent colour for "needs attention"; everything else neutral.
