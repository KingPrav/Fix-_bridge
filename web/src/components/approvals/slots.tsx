// Server: approval status is request-time data. Render inside <Suspense>; never cache it.
import { connection } from "next/server";
import { statusFor } from "@/lib/approvals/server";
import type { SubjectType } from "@/lib/approvals/types";
import { ApprovalControl } from "./approval-control";

export async function ApprovalSlot({
  type,
  id,
  title,
  trigger,
  needsSignature,
  className,
}: {
  type: SubjectType;
  id: string;
  title: string;
  trigger?: string;
  needsSignature?: boolean;
  className?: string;
}) {
  await connection();
  const status = await statusFor(type, id);
  if (!status) return null;
  return <ApprovalControl subject={{ type, id }} status={status} title={title} trigger={trigger} needsSignature={needsSignature} className={className} />;
}
