"use client";

import type { ApprovalStatus } from "@/lib/approvals/types";
import { cn } from "@/lib/utils";
import { ApprovalBadge } from "./approval-badge";
import { SignOffDialog, type Subject } from "./sign-off-dialog";

/** Status badge plus the sign-off button, for any job, step, bridge workflow or plan. */
export function ApprovalControl({
  subject,
  status,
  needsSignature,
  title,
  trigger = "Sign",
  onSigned,
  className,
}: {
  subject: Subject;
  status: ApprovalStatus | null | undefined;
  needsSignature?: boolean;
  title: string;
  trigger?: string;
  onSigned?: (s: ApprovalStatus) => void;
  className?: string;
}) {
  const job = subject.type === "job";
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {status ? (
        <ApprovalBadge status={status} opts={{ needsSignature, job }} />
      ) : (
        <span className="text-sm text-muted-foreground">Checking approval…</span>
      )}
      <SignOffDialog subject={subject} title={title} trigger={trigger} needsSignature={needsSignature} onSigned={onSigned} />
    </div>
  );
}
