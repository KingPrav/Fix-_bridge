import { formatProbability } from "@/lib/priority";
import type { TreeNode } from "@/lib/model/types";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function splitTest(n: TreeNode): string {
  if (n.kind === "categorical") return `in {${(n.categories ?? []).join(", ")}}`;
  return `≤ ${n.threshold == null ? "?" : fmt.format(n.threshold)}`;
}

function Counts({ n }: { n: TreeNode }) {
  return (
    <span className="text-xs text-muted-foreground">
      <span className="font-mono tabular-nums">{formatProbability(n.probability)}</span> ·{" "}
      <span className="font-mono tabular-nums">{n.positives}</span> of{" "}
      <span className="font-mono tabular-nums">{n.samples}</span> met the rule
    </span>
  );
}

function Branch({
  nodes,
  id,
  answer,
  depth,
}: {
  nodes: Map<number, TreeNode>;
  id: number | undefined;
  answer?: string;
  depth: number;
}) {
  const n = id == null ? undefined : nodes.get(id);
  if (!n) return null;
  const prefix = answer ? <span className="font-medium">{answer}: </span> : null;
  if (n.leaf || n.left == null || n.right == null) {
    return (
      <li className="py-0.5 text-sm">
        {prefix}
        Leaf <span className="font-mono tabular-nums">#{n.id}</span>, <Counts n={n} />
      </li>
    );
  }
  const missing = n.missingGoesLeft == null ? null : n.missingGoesLeft ? "missing values go yes" : "missing values go no";
  return (
    <li className="py-0.5 text-sm">
      <details open={depth < 2} className="group">
        <summary className="cursor-pointer rounded-sm marker:text-muted-foreground hover:bg-muted/50">
          {prefix}
          {n.featureLabel ?? n.feature} <span className="font-mono tabular-nums">{splitTest(n)}</span>?{" "}
          <Counts n={n} />
          {missing && <span className="text-xs text-muted-foreground"> · {missing}</span>}
        </summary>
        <ul className="ml-2 border-l pl-4">
          <Branch nodes={nodes} id={n.left} answer="yes" depth={depth + 1} />
          <Branch nodes={nodes} id={n.right} answer="no" depth={depth + 1} />
        </ul>
      </details>
    </li>
  );
}

/** Collapsible node tree. Native <details>, so it works without client JS. */
export function TreeView({ nodes }: { nodes: TreeNode[] }) {
  if (!nodes.length) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return (
    <ul className="flex flex-col">
      <Branch nodes={byId} id={nodes[0].id} depth={0} />
    </ul>
  );
}
