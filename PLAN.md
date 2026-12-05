# BridgeWatch MA: build plan

Grok Bot Hackathon, Bridges track (owner: MassDOT). Saturday 2026-12-05. **Hacking stops at 3:00 PM ET.**

Goal: a web app on the 200 real Massachusetts bridges that ranks which ones need attention and shows the evidence for each. No AI agent and no API keys: it is a data dashboard.

Rules live in [CLAUDE.md](CLAUDE.md): **no Streamlit**; Next.js + Tailwind + shadcn/ui; only the hackathon dataset; no agent.

---

## 0. Current state

| Item | Where | Status |
|---|---|---|
| Dataset | `data/bridges/` | Present. `bridges.sqlite` opens from Node's built-in `node:sqlite` (checked: 200 bridges, 50 G / 111 F / 39 P, 140 Greater Boston / 60 Western MA, all 8 tables readable) |
| ui-ux-pro-max skill | `.claude/skills/ui-ux-pro-max/` | Installed, search script tested |
| unslop skill | `.claude/skills/unslop/` | Installed |
| Stack rule | `CLAUDE.md` | Written |
| BridgeWatch (Streamlit) code | removed | Not used. Its idea (a transparent priority rule + "why this bridge" explanation) is rebuilt in TypeScript |
| App code | `web/` | Phases 1-4 done: Overview (KPIs, map, inspect-first), Bridges table, Bridge detail, report PDFs. Next: Phase 5 polish (unslop) |

Open a new Claude Code session in `enlaye-hackathon/` so the skills and `CLAUDE.md` load.

---

## 1. Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | **Next.js (App Router), TypeScript** | Server code and UI in one app: the SQLite file is read on the server, no separate backend. Vite would need its own API server for that |
| Styling | **Tailwind CSS v4** | Required by rule; ui-ux-pro-max has `nextjs`, `shadcn` and `html-tailwind` profiles |
| Components | **shadcn/ui** (Card, Table, Tabs, Badge, Sheet, Command, Dialog, Chart, Sonner) + `lucide-react` icons | Required by rule; editable source, no lock-in |
| Charts | shadcn `chart` (Recharts) | Rating history lines, element condition bars, KPI sparklines |
| Map | **MapLibre GL** via `react-map-gl/maplibre`, free OSM/Carto basemap | 200 points coloured by priority; no API key |
| Data | `node:sqlite` (built into Node 26), read-only, in `lib/db.ts` | No native module to compile; checked working |
| Tables | TanStack Table under the shadcn `data-table` pattern | Sort, filter, search over 200 rows |
| Validation | `zod` | Route params and search filters |
| Deploy | Vercel | One command; the SQLite file ships with the app (read-only) |

---

## 2. Skills and plugins for each phase

Installed and ready: ui-ux-pro-max, unslop, dataviz, data:*, anthropic-skills:pdf, humanizer, run, simplify, code-review, security-review, built-in browser.

Worth adding (from the plugin catalog, both from verified publishers):
- **Vercel** plugin: `react-best-practices` and deploy skills. Used in Phases 4 and 7.
- **Playwright** plugin (Microsoft): browser tests in Phase 6. The built-in browser covers this if you skip it.

Optional: the shadcn MCP server (`npx shadcn@latest mcp init --client claude`) lets Claude browse and add registry components directly. The context7 docs server is configured but needs authorising through `/mcp` before it works.

| Phase | Skills / plugins | What each one does here |
|---|---|---|
| 1 Scaffold | Vercel `bootstrap` (if installed), shadcn CLI | Create the Next.js + Tailwind + shadcn app |
| 2 Data layer | `data:explore-data`, `data:sql-queries`, `data:validate-data` | Check columns and quirks, write the queries, check numbers match the README |
| 3 Design system | `ui-ux-pro-max` | Palette, type, spacing and layout as Tailwind tokens |
| 4 Screens | `ui-ux-pro-max` (`--stack nextjs`, `--stack shadcn`), `dataviz` | Component rules; chart, KPI and map colour rules |
| 5 Polish | `unslop`, `humanizer`, then `ui-ux-pro-max` pre-delivery checklist | Remove AI-looking tells; plain UI copy; accessibility checks |
| 6 Verify | `run`, built-in browser or Playwright, `data:validate-data` | Click through every screen; check numbers against the data |
| 7 Ship | `simplify`, `code-review`, `security-review`, Vercel deploy | Clean up, catch bugs, check the PDF route can't read outside `data/bridges/docs`, deploy |

---

## 3. Step-by-step

Times are targets for today. If a phase overruns, drop ⭐ items first. Never drop the real-data map, table or bridge detail.

### Phase 1. Scaffold (15 min)
1. `npx create-next-app@latest web --ts --tailwind --app --eslint --src-dir --import-alias "@/*"` (in `enlaye-hackathon/`).
2. `cd web && npx shadcn@latest init`, then `npx shadcn@latest add card table tabs badge button input sheet dialog command chart sonner skeleton separator scroll-area`.
3. `npm i zod @tanstack/react-table maplibre-gl react-map-gl`.
4. `.env.local` (paths only, no keys): `BRIDGES_DB=../data/bridges/bridges.sqlite`, `BRIDGES_DOCS=../data/bridges/docs`.
5. `next.config.ts`: set `outputFileTracingIncludes` so `data/bridges/**` ships with the server on deploy.

**Done when:** `npm run dev` shows the shadcn starter page.

### Phase 2. Data layer (20 min)
`web/src/lib/db.ts`: one read-only `DatabaseSync`, reused across requests.

`web/src/lib/bridges.ts` (typed functions, all server-only):
- `listBridges()` → id, BDEPT (`A-13-025` = chars 1-6 of the structure number), BIN (chars 7-9), town, cluster, facility carried, feature crossed, year built, ADT, condition G/F/P, deck/super/sub ratings, scour code, posting status, lat/lon.
- Lat/lon: `LAT_016` = DDMMSSss, `LONG_017` = DDDMMSSss, west → negate. `deg + min/60 + (sec/100)/3600`.
- `priorityScore(bridge)`: a transparent points rule, shown in the UI, e.g. Poor condition +40, lowest rating ≤ 5 with ADT in top quartile +20, structural eval ≤ 4 +20, scour critical (≤ 3) +15, posted/closed +10, rating dropped in last 2 cycles +10, open high-priority work orders +5. Each point has a reason string, so every score explains itself.
- `bridgeDetail(id)`: rating history (deck/super/sub by `NBI_YEAR`), elements (CS1-CS4), work orders (open/closed, hours), storms in the bridge's county since its last inspection, matching report PDFs (file name starts with `BDEPT_BIN`).
- `kpis()`: Poor count, posted/closed count, open work orders, overdue inspections (last inspection `DATE_OF_INSPECT_090` MMYY + `INSPECT_FREQ_MONTHS_091` < today), scour-critical bridges with a flood since last inspection.

**Done when:** a quick script or route prints 200 bridges, 50/111/39, and all coordinates fall inside Massachusetts (lat 41.2-42.9, lon -73.5 to -69.9).

### Phase 3. Design system (10 min)
1. `python3 .claude/skills/ui-ux-pro-max/scripts/search.py "bridge inspection triage dashboard state agency" --design-system`
2. `... --stack shadcn` and `... --stack nextjs` for component rules.
3. Put the result into `globals.css` as shadcn CSS variables (`--background`, `--primary`, `--destructive`, plus `--condition-good|fair|poor` and `--priority`). Pick the font pair it suggests via `next/font`.
4. Direction to aim for: a quiet, data-dense engineering tool. Neutral surfaces, one warm accent for "needs attention", tabular numbers.

### Phase 4. Screens (40 min)
Layout: left sidebar (shadcn `sidebar`) with Overview and Bridges. Cluster filter (Greater Boston / Western MA / All) in the header, kept in the URL.

1. **Overview** `/`
   - KPI row (4 cards, from `kpis()`).
   - **Map** (the one bright element): 200 points, size by ADT, colour by priority band, click → detail sheet.
   - "Inspect first" table: top 15 by priority score with the reasons as badges.
2. **Bridges** `/bridges`: full data table, search by town / BDEPT / road, sort by score, condition, age, ADT.
3. **Bridge detail** `/bridges/[id]`:
   - Header: road, feature crossed, town, condition badges, posting status.
   - "Why this bridge" list from the score reasons.
   - Rating history chart 1992-2025 (deck, super, sub lines).
   - Element condition stacked bars (CS1-CS4), for the 104 bridges that have element data.
   - Work orders table, labelled **Simulated**.
   - Inspection reports list with links (served by a route that streams the PDF from `data/bridges/docs`), labelled Public or Simulated.

### Phase 5. Polish (15 min)
1. Screenshot Overview and Bridge detail in the browser.
2. Run `/unslop` on each, pointing it at the page and component files. Let it do audit → spacing → colour → copy → type passes. Skip hero images and story video.
3. Run the ui-ux-pro-max pre-delivery checklist: contrast 4.5:1, focus rings, keyboard on the table and map, `prefers-reduced-motion`, no emoji icons.

### Phase 6. Verify (10 min)
1. `run` skill / `npm run dev`, then click every screen in the built-in browser.
2. Check numbers against the data README: 200 bridges, 50/111/39, 140/60.
3. Open the top 5 "inspect first" bridges and check each reason against the raw row.

### Phase 7. Ship (before 3:00 PM)
1. `simplify` and `code-review` on the diff; `security-review` (PDF route rejects paths outside `data/bridges/docs`; DB opened read-only).
2. Deploy to Vercel; check the deployed URL.
3. Submit the link on the team form **before 3:00 PM**.
4. 3-minute demo: the problem (reports pile up) → map and "inspect first" list on real data → bridge detail evidence (rating history, elements, reports, work orders) → what MassDOT does with it next month.

### ⭐ If ahead
- OCR the 10 scanned reports.
- Load `stretch/PUBLIC_nbi_massachusetts_full_2025.txt` (5,311 bridges) as a scale view on the map.
- One-page printable work packet per bridge.

---

## 4. Risks
| Risk | Mitigation |
|---|---|
| Time | Cut order: ⭐ items → unslop pass. Keep map, table, detail |
| `node:sqlite` on the deploy host | Vercel's Node 22+ runtimes include it; if not, swap `lib/db.ts` to `better-sqlite3` (same API shape) |
| Simulated data shown as real | Rule in CLAUDE.md; badges in UI |
| Priority score mistaken for a prediction | It is a transparent rule with visible reasons shown on every bridge |
