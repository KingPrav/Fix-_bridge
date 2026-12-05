import { Dancing_Script } from "next/font/google";
import { SIG_H, SIG_W, type SignatureMethod } from "@/lib/approvals/types";
import { cn } from "@/lib/utils";

/** Script face for typed signatures, so a typed name still reads as a signature. */
export const scriptFont = Dancing_Script({ subsets: ["latin"], weight: ["500"], display: "swap" });

/** A stored signature: the drawn path, or the typed name in the script face. */
export function SignatureView({
  method,
  svg,
  name,
  className,
}: {
  method: SignatureMethod;
  svg: string;
  name: string;
  className?: string;
}) {
  if (method === "drawn" && svg) {
    return (
      <svg viewBox={`0 0 ${SIG_W} ${SIG_H}`} className={cn("h-16 w-auto text-foreground", className)} role="img" aria-label={`Drawn signature of ${name}`}>
        <path d={svg} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <span className={cn(scriptFont.className, "block text-3xl leading-tight text-foreground", className)} aria-label={`Typed signature of ${name}`}>
      {name}
    </span>
  );
}
