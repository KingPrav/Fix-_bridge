"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Info, PenLine, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { SimParams } from "@/lib/sim/types";
import { CONSENT_TEXT, PROTOTYPE_NOTE, intentText, type ApprovalRecord, type ApprovalStatus, type Decision, type SubjectType } from "@/lib/approvals/types";
import { cn } from "@/lib/utils";
import { ApprovalBadge } from "./approval-badge";
import { SignaturePad, type SignatureValue } from "./signature-pad";
import { SnapshotSummary } from "./snapshot-summary";

export interface Subject {
  type: SubjectType;
  id: string;
  /** Parameters of a browser re-run; omitted for the default run. */
  params?: SimParams;
}

interface Preview {
  snapshot: Record<string, unknown> & { kind: string };
  hash: string;
  records: ApprovalRecord[];
  status: ApprovalStatus;
}

interface Signer {
  name: string;
  title: string;
  pe: string;
  email: string;
}

const SIGNER_KEY = "bridgewatch.signer";
const EMPTY: Signer = { name: "", title: "District Bridge Engineer", pe: "", email: "" };

function loadSigner(): Signer {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(SIGNER_KEY) ?? "{}") };
  } catch {
    return EMPTY;
  }
}

export function SignOffDialog({
  subject,
  title,
  trigger,
  needsSignature,
  onSigned,
}: {
  subject: Subject;
  title: string;
  /** Button text on the trigger. */
  trigger: string;
  needsSignature?: boolean;
  onSigned?: (s: ApprovalStatus) => void;
}) {
  const router = useRouter();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signer, setSigner] = useState<Signer>(EMPTY);
  const [comment, setComment] = useState("");
  const [consent, setConsent] = useState(false);
  const [sig, setSig] = useState<SignatureValue>({ method: "typed", svg: "" });
  const [busy, setBusy] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ApprovalRecord | null>(null);

  const paramsKey = JSON.stringify(subject.params ?? null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch("/api/approvals/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subjectType: subject.type, subjectId: subject.id, params: subject.params }),
    })
      .then(async (r) => (r.ok ? ((await r.json()) as Preview) : Promise.reject(new Error(((await r.json()) as { error: string }).error))))
      .then((p) => live && setPreview(p))
      .catch((e) => live && setLoadError(String(e instanceof Error ? e.message : e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paramsKey stands in for subject.params
  }, [open, subject.type, subject.id, paramsKey]);

  const onOpen = (o: boolean) => {
    setOpen(o);
    if (o) {
      setPreview(null);
      setLoadError(null);
      setSigner(loadSigner());
      setComment("");
      setConsent(false);
      setSig({ method: "typed", svg: "" });
      setError(null);
      setDone(null);
    }
  };

  const latest = preview?.status.latest ?? null;
  // Only this item's own approval can be revoked here; a job covered by the plan is revoked on the plan.
  const canRevoke = latest?.decision === "approved" && !preview?.status.viaPlan;

  const submit = async (decision: Decision) => {
    setError(null);
    if (signer.name.trim().length < 2) return setError("Enter your full name.");
    if (signer.title.trim().length < 2) return setError("Enter your title or role.");
    if (!consent) return setError("Tick the box to agree to sign electronically.");
    if (decision !== "approved" && !comment.trim()) return setError(decision === "rejected" ? "Say why you are rejecting it." : "Say why you are revoking the approval.");
    if (sig.method === "drawn" && !sig.svg) return setError("Draw your signature, or switch to Type.");
    setBusy(decision);
    try {
      const res = await fetch("/api/approvals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          subjectType: subject.type,
          subjectId: subject.id,
          params: subject.params,
          decision,
          refId: decision === "revoked" ? latest?.id : undefined,
          signerName: signer.name,
          signerTitle: signer.title,
          peNumber: signer.pe || undefined,
          signerEmail: signer.email || undefined,
          comment: comment.trim() || undefined,
          signatureMethod: sig.method,
          signatureSvg: sig.method === "drawn" ? sig.svg : undefined,
          consentGiven: true,
        }),
      });
      const out = (await res.json()) as { record?: ApprovalRecord; status?: ApprovalStatus; error?: string };
      if (!res.ok || !out.record || !out.status) throw new Error(out.error ?? `Could not save (${res.status})`);
      localStorage.setItem(SIGNER_KEY, JSON.stringify(signer));
      setDone(out.record);
      setPreview((p) => (p ? { ...p, status: out.status!, records: [...p.records, out.record!] } : p));
      onSigned?.(out.status);
      router.refresh();
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(null);
    }
  };

  const set = (k: keyof Signer) => (e: React.ChangeEvent<HTMLInputElement>) => setSigner((s) => ({ ...s, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className="h-11 px-4 text-base print:hidden">
          <PenLine aria-hidden />
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Signing records your name, the time and your decision against exactly the details below, so everyone can see this work was authorised.
            {needsSignature ? " This is a safety action: nothing goes ahead until the responsible engineer signs." : " Nothing goes ahead until the responsible engineer signs."}
          </DialogDescription>
        </DialogHeader>

        <section aria-label="What you are signing" className="flex flex-col gap-2 rounded-md border p-3">
          {loadError ? (
            <p role="alert" className="text-base">
              Could not load this item: {loadError}
            </p>
          ) : !preview ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Status now</span>
                <ApprovalBadge status={preview.status} opts={{ needsSignature, job: subject.type === "job" }} />
              </div>
              <SnapshotSummary snapshot={preview.snapshot} />
              <p className="text-sm text-muted-foreground">
                Snapshot hash <span className="font-mono break-all">{preview.hash}</span>. It is recomputed on the server when you sign; if the plan changes later, this
                decision shows as stale.
              </p>
            </>
          )}
        </section>

        {done ? (
          <div role="status" className="flex flex-col gap-1 rounded-md border p-3 text-base">
            <span className="flex items-center gap-1.5 font-medium">
              <Check className="size-4" aria-hidden />
              Saved as record #{done.id}: {done.decision}, signed by {done.signer_name}
            </span>
            <span className="font-mono text-sm break-all text-muted-foreground">Record hash {done.record_hash}</span>
          </div>
        ) : (
          <form className="flex flex-col gap-3" onSubmit={(e) => e.preventDefault()}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id={`${ids}-name`} label="Your full name">
                <Input className="h-11 text-base" id={`${ids}-name`} value={signer.name} onChange={set("name")} autoComplete="name" required />
              </Field>
              <Field id={`${ids}-title`} label="Your job title">
                <Input className="h-11 text-base" id={`${ids}-title`} value={signer.title} onChange={set("title")} required />
              </Field>
              <Field id={`${ids}-pe`} label="PE licence number (optional)">
                <Input id={`${ids}-pe`} value={signer.pe} onChange={set("pe")} className="h-11 font-mono text-base" />
              </Field>
              <Field id={`${ids}-email`} label="Email (optional)">
                <Input className="h-11 text-base" id={`${ids}-email`} type="email" value={signer.email} onChange={set("email")} autoComplete="email" />
              </Field>
            </div>
            <Field id={`${ids}-comment`} label="Comment (required to reject or revoke)">
              <Textarea className="text-base" id={`${ids}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={2000} />
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-muted-foreground">Signature</span>
              <SignaturePad value={sig} onChange={setSig} name={signer.name} />
            </div>
            <div className="rounded-md bg-muted px-3 py-2 text-base">
              <p>{intentText(signer.name, "approved")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                A rejection is recorded as &ldquo;reject this work&rdquo; and a revocation as &ldquo;revoke my earlier approval of this work&rdquo;, with the same signature
                statement.
              </p>
            </div>
            <label className="flex items-start gap-2 text-base">
              <Checkbox className="mt-1 size-5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} aria-labelledby={`${ids}-consent`} />
              <span id={`${ids}-consent`}>{CONSENT_TEXT} My typed or drawn mark, with my name and the time, is kept with this record.</span>
            </label>
            {error && (
              <p role="alert" className="text-base font-medium">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {canRevoke && (
                <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => submit("revoked")} disabled={!!busy || !preview}>
                  <Undo2 aria-hidden />
                  {busy === "revoked" ? "Revoking…" : "Revoke approval"}
                </Button>
              )}
              <Button type="button" variant="outline" className="h-11 px-4 text-base" onClick={() => submit("rejected")} disabled={!!busy || !preview}>
                <X aria-hidden />
                {busy === "rejected" ? "Rejecting…" : "Reject"}
              </Button>
              <Button type="button" className="h-11 px-4 text-base" onClick={() => submit("approved")} disabled={!!busy || !preview}>
                <Check aria-hidden />
                {busy === "approved" ? "Signing…" : "Approve this work"}
              </Button>
            </div>
          </form>
        )}

        <DialogFooter className="sm:justify-start">
          <p className={cn("flex items-start gap-1.5 text-sm text-muted-foreground")}>
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {PROTOTYPE_NOTE}
          </p>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-sm font-medium text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}
