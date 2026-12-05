// What is being approved, read back from the server's snapshot (the exact data that is hashed).
import { Tag } from "@/components/dispatch/tags";
import { fmtDay } from "@/lib/workflows/view";

type Snap = Record<string, unknown> & { kind: string };
type Src = { label: string; ref: string; kind?: string };

const CLOSURE: Record<string, string> = { none: "No lane closure", lane: "Lane closure", full: "Full closure" };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const dates = (a: unknown, b: unknown) => (!a ? "Not scheduled" : !b || a === b ? fmtDay(String(a)) : `${fmtDay(String(a))} to ${fmtDay(String(b))}`);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

function Sources({ list }: { list: Src[] }) {
  if (!list.length) return <span className="text-muted-foreground">None</span>;
  return (
    <ul className="flex flex-col gap-0.5">
      {list.slice(0, 6).map((s, i) => (
        <li key={i}>
          {s.label} {s.kind === "simulated" && <Tag>Simulated</Tag>}
          <span className="block font-mono text-sm break-all text-muted-foreground">{s.ref}</span>
        </li>
      ))}
      {list.length > 6 && <li className="text-muted-foreground">and {list.length - 6} more</li>}
    </ul>
  );
}

function Run({ s }: { s: Snap }) {
  const p = s.params as { seed: number; weatherYear: number } | undefined;
  return (
    <span>
      <span className="font-mono">{String(s.runId)}</span> · seed <span className="font-mono">{p?.seed}</span> · weather {p?.weatherYear} <Tag>Simulated</Tag>
    </span>
  );
}

export function SnapshotSummary({ snapshot: s }: { snapshot: Snap }) {
  return (
    <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-base">
      {s.kind === "job" && (
        <>
          <Row label="Job">
            {String(s.workType)} {Boolean(s.simulated) && <Tag>Simulated work order</Tag>}
          </Row>
          <Row label="Bridge">
            <span className="font-mono">{String(s.bdept)}</span> {String(s.bridge)}, {String(s.town)}
          </Row>
          <Row label="Crew">
            <span className="font-mono">{String(s.crew ?? "No crew")}</span> <Tag>Simulated</Tag>
          </Row>
          <Row label="Dates">{dates(s.start, s.end)}</Row>
          <Row label="Closure">{CLOSURE[String(s.closure)] ?? String(s.closure)}</Row>
          <Row label="Road-user cost">
            {!s.userCostPerDay ? <span className="text-muted-foreground">None</span> : <>About {usd(Number(s.userCostPerDay))} a weekday</>} <Tag>Modelled</Tag>
          </Row>
          <Row label="Run">
            <Run s={s} />
          </Row>
          <Row label="Sources">
            <Sources list={s.sources as Src[]} />
          </Row>
        </>
      )}
      {s.kind === "step" && (
        <>
          <Row label="Bridge">
            <span className="font-mono">{String(s.bdept)}</span>
          </Row>
          <Row label="Action">{String(s.title)}</Row>
          <Row label="Owner">{String(s.owner)}</Row>
          <Row label="Why">{String(s.why)}</Row>
          <Row label="Sources">
            <Sources list={s.sources as Src[]} />
          </Row>
        </>
      )}
      {s.kind === "bridge-workflow" && (
        <>
          <Row label="Bridge">
            <span className="font-mono">{String(s.bdept)}</span>
          </Row>
          <Row label="Steps">{(s.steps as unknown[]).length} workflow steps, as listed on this page</Row>
          <Row label="Crew jobs">
            {(s.jobs as unknown[]).length} jobs from the default run <Tag>Simulated</Tag>
          </Row>
          <Row label="Run">
            <span className="font-mono">{String(s.runId)}</span>
          </Row>
        </>
      )}
      {s.kind === "plan" && (
        <>
          <Row label="Plan">Crew delegations for the quarter starting {fmtDay(String((s.params as { quarterStart: string }).quarterStart))}</Row>
          <Row label="Delegations">
            {(s.jobs as unknown[]).length} jobs with a crew and dates <Tag>Simulated</Tag>
          </Row>
          <Row label="Run">
            <Run s={s} />
          </Row>
          <Row label="Sources">
            <ul>
              {(s.sources as string[]).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </Row>
        </>
      )}
    </dl>
  );
}
