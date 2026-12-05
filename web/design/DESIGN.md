# BridgeWatch MA design system

Tokens: `web/design/tokens.css`. Paste its `:root`, `.dark` and `@theme inline` blocks into `src/app/globals.css` over shadcn's generated ones.

## Direction

A quiet inspection worksheet. Cool grey surfaces, hairline borders and tabular numbers carry the screen. Colour is kept for two jobs only: a bridge's condition (always with its word) and the one orange that says "look at this first".

## Fonts

IBM Plex Sans for UI text and IBM Plex Mono for numbers, IDs and axis labels. Plex is an engineering face with clear figures, and the mono matches its metrics.

```ts
// src/app/layout.tsx
import { IBM_Plex_Sans, IBM_Plex_Mono } from "next/font/google";
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });
// <html className={`${plexSans.variable} ${plexMono.variable}`}>  body: "font-sans antialiased"
```

`tokens.css` maps `--font-sans` / `--font-mono` to these. Put `tabular-nums` on every column, KPI and tooltip that shows numbers. Use `font-mono` for structure numbers (`STRUCTURE_NUMBER_008`), ratings, years and chart ticks.

## Type scale

| Role | Class | Weight |
|---|---|---|
| Page title | `text-xl` (20px) | 600 |
| Section / card title | `text-sm` (14px) | 600 |
| Body, table cells | `text-sm` (14px) | 400 |
| Labels, captions, table headers | `text-xs` (12px) | 500, `text-muted-foreground` |
| KPI number | `text-2xl` (24px) `font-mono tabular-nums` | 500 |

Sentence case everywhere. Normal tracking. No text under 12px.

## Spacing and radius

- 4px grid only (Tailwind steps). Card padding `p-4`; gap between cards `gap-4`; inside a card `gap-2` or `gap-3`. Page gutter `px-6`.
- `--radius` is 6px. Cards `rounded-lg`, buttons/inputs `rounded-md`, badges `rounded-sm`. No full pills except the map legend dots.
- Depth comes from `bg-background` page vs `bg-card` panels plus `border`. No shadows beyond shadcn's `shadow-xs` on inputs.

## Condition colours (Good / Fair / Poor)

NBI lowest of deck/super/sub: Good 7-9, Fair 5-6, Poor 0-4.

- Always render the word. The pattern is a small badge: `bg-condition-poor text-condition-poor-foreground` + text "Poor", or text-only `text-condition-poor` + a lucide icon (`CircleCheck` good, `CircleMinus` fair, `CircleAlert` poor) + the word.
- Do not tint whole rows or cards with condition colour. Use it on the badge and nowhere else in the row.
- Element condition states: `--cs-1` (Good), `--cs-2` (Fair), `--cs-3` (Poor), `--cs-4` (Severe). Legend shows "CS1 Good" etc.

## Priority (the single accent)

- `--priority` (safety orange) means "needs attention" and nothing else. Use it once or twice per screen: the rank marker on the top rows, the attention count KPI, the selected bridge's ring on the map.
- Buttons, links, focus rings, active nav stay neutral (`--primary` is near-black / near-white).
- `--destructive` is for destructive actions only, not for Poor.

## Charts (Recharts via shadcn `chart`)

```ts
const ratingConfig = {
  deck:           { label: "Deck",           color: "var(--chart-1)" },
  superstructure: { label: "Superstructure", color: "var(--chart-2)" },
  substructure:   { label: "Substructure",   color: "var(--chart-3)" },
} satisfies ChartConfig;
const csConfig = {
  cs1: { label: "CS1 Good",   color: "var(--cs-1)" },
  cs2: { label: "CS2 Fair",   color: "var(--cs-2)" },
  cs3: { label: "CS3 Poor",   color: "var(--cs-3)" },
  cs4: { label: "CS4 Severe", color: "var(--cs-4)" },
} satisfies ChartConfig;
```

- Rating history: `type="stepAfter"` lines, `strokeWidth={2}`, no dots except the latest point. Second cue besides colour: substructure is dashed (`strokeDasharray="4 3"`), and each line ends with a direct text label. Y axis fixed 0-9, ticks 0/4/6/9. A faint `ReferenceLine y={4}` in `--chart-4` labelled "Poor at 4 or below".
- Element bars: horizontal stacked 100% bars, one per element, CS1 to CS4 left to right, `radius={0}`, 1px `var(--card)` gap between segments. Show the CS3+CS4 share as a mono number at the row end.
- Grid: horizontal lines only, `stroke="var(--border)"`. Axis ticks `font-mono text-xs fill-muted-foreground`. No gradient fills. Set `isAnimationActive={false}`.
- Any series from a `simulated_*` table gets `strokeDasharray="2 2"`, 60% opacity, and "Simulated" in its legend label and tooltip.

## Map points

- Circle markers, radius 5px (priority 1-2) and 7px (priority 3-4). Fill `--priority-1..4` by priority quartile. Stroke 1px `var(--card)` so neutral low-priority points stay visible on the basemap.
- Draw higher priority on top (sort ascending before render).
- Selected: 2px `var(--foreground)` ring at radius +3. Hover: tooltip with name, structure number (mono), condition badge and rank.
- Basemap: a light grey / dark grey vector style without colour roads (e.g. CARTO Positron / Dark Matter) so the ramp is the only colour.
- Legend under the map with four dots and labels "Low", "Moderate", "High", "Highest". Colour is never the only cue: tooltip and table carry rank and condition text.

## Tables

- shadcn `Table` + TanStack. Row height 36px (`h-9`, cell `py-2 px-3`), `text-sm`, header `text-xs font-medium text-muted-foreground`, sticky header.
- Numbers right-aligned, `font-mono tabular-nums`. Structure number first in mono.
- Row hover `bg-muted/50`; selected row `bg-accent`. Zebra striping off.
- Rank column shows the number; ranks needing attention get a 2px left border in `--priority`.

## Do not

- No gradients, glows, gradient text, blurred blobs, glass cards or coloured shadows.
- No uppercase tracked labels, no weights above 600, no italics for emphasis.
- No emoji anywhere; icons are lucide-react at `size-4`, `stroke-width` 1.75, `text-muted-foreground`.
- No colour-only status. No condition colour on row backgrounds. No second accent colour.
- No `animate-pulse`/`ping` on markers, no `hover:scale`, no `transition-all`.
- No sparkle icon or "AI" badge on agent answers; label them by what they are ("Recommendation").

## Contrast check

Computed by converting the oklch tokens to sRGB and applying the WCAG 2.x formula (script: `/private/tmp/claude-501/s/873647141517/scratchpad/contrast.py`). All text pairs are at least 4.5:1.

| Pair | Light | Dark |
|---|---|---|
| `condition-good` on `condition-good-foreground` | 5.93 | 9.20 |
| `condition-good` on `background` | 5.68 | 9.28 |
| `condition-good` on `card` | 5.93 | 8.66 |
| `condition-fair` on `condition-fair-foreground` | 6.13 | 9.97 |
| `condition-fair` on `background` | 5.88 | 10.06 |
| `condition-fair` on `card` | 6.13 | 9.39 |
| `condition-poor` on `condition-poor-foreground` | 6.62 | 7.10 |
| `condition-poor` on `background` | 6.35 | 7.16 |
| `condition-poor` on `card` | 6.62 | 6.69 |
| `priority` on `priority-foreground` | 4.99 | 8.08 |
| `priority` on `background` | 4.78 | 8.15 |
| `priority` on `card` | 4.99 | 7.61 |
| `muted-foreground` on `background` | 6.25 | 7.10 |
| `muted-foreground` on `card` | 6.53 | 6.64 |
| `muted-foreground` on `muted` | 5.73 | 5.82 |
| `foreground` on `background` | 16.57 | 15.91 |
| `destructive` on `card` | 6.08 | 6.18 |

Map points against `background` (non-text): priority-3 3.24 / 6.10 and priority-4 4.78 / 8.15 pass 3:1. Priority-1 (1.92 / 2.55) and priority-2 (2.41 / 4.35) are deliberately quiet; the 1px card-coloured stroke and the table keep them findable.
