"use client";

import { useRef, useState } from "react";
import { Eraser, Keyboard, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SIG_H, SIG_W, type SignatureMethod } from "@/lib/approvals/types";
import { cn } from "@/lib/utils";
import { scriptFont } from "./signature-view";

export interface SignatureValue {
  method: SignatureMethod;
  svg: string; // path data when drawn
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Draw with a mouse, pen or finger (pointer events on an SVG), or type: the typed name is rendered
 * in a script face and is the keyboard-accessible way to sign.
 */
export function SignaturePad({ value, onChange, name }: { value: SignatureValue; onChange: (v: SignatureValue) => void; name: string }) {
  const box = useRef<SVGSVGElement>(null);
  const drawing = useRef(false);
  const [path, setPath] = useState(value.svg);
  const pathRef = useRef(value.svg);

  const point = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return [r1(((e.clientX - r.left) / r.width) * SIG_W), r1(((e.clientY - r.top) / r.height) * SIG_H)];
  };

  const last = useRef<number[]>([0, 0]);
  const draw = (next: string) => {
    pathRef.current = next;
    setPath(next);
  };

  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Some synthetic or pen events have no capturable pointer; drawing still works without capture.
    }
    drawing.current = true;
    const [x, y] = point(e);
    last.current = [x, y];
    const p = pathRef.current;
    draw(`${p}${p ? " " : ""}M${x} ${y} L${x} ${y}`);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    const [x, y] = point(e);
    // Skip points closer than 2 units to the last one: keeps the path small (the API caps it at 50 KB).
    if (Math.hypot(x - last.current[0], y - last.current[1]) < 2) return;
    last.current = [x, y];
    draw(`${pathRef.current} L${x} ${y}`);
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange({ method: "drawn", svg: pathRef.current });
  };
  const clear = () => {
    draw("");
    onChange({ method: "drawn", svg: "" });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="lg"
          value={value.method}
          onValueChange={(m) => m && onChange({ method: m as SignatureMethod, svg: m === "drawn" ? path : "" })}
          aria-label="How to sign"
        >
          <ToggleGroupItem className="h-11 px-4 text-base" value="typed" aria-label="Type your signature">
            <Keyboard aria-hidden />
            Type
          </ToggleGroupItem>
          <ToggleGroupItem className="h-11 px-4 text-base" value="drawn" aria-label="Draw your signature">
            <PenLine aria-hidden />
            Draw
          </ToggleGroupItem>
        </ToggleGroup>
        {value.method === "drawn" && (
          <Button type="button" variant="ghost" className="h-11 px-4 text-base" onClick={clear} disabled={!path}>
            <Eraser aria-hidden />
            Clear
          </Button>
        )}
      </div>
      {value.method === "drawn" ? (
        <div className="relative rounded-md border bg-background">
          <svg
            ref={box}
            viewBox={`0 0 ${SIG_W} ${SIG_H}`}
            className="block aspect-[10/3] w-full cursor-crosshair touch-none"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            role="img"
            aria-label="Signature pad. Draw with a mouse, pen or finger; to sign with the keyboard, choose Type."
            data-testid="signature-pad"
          >
            <line x1={16} x2={SIG_W - 16} y1={SIG_H - 28} y2={SIG_H - 28} stroke="var(--border)" strokeWidth={1} />
            <path d={path} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {!path && <span className="pointer-events-none absolute bottom-2 left-4 text-sm text-muted-foreground">Sign above the line</span>}
        </div>
      ) : (
        <div className="flex aspect-[10/3] items-center rounded-md border bg-background px-4" aria-live="polite">
          <span className={cn(scriptFont.className, "text-4xl leading-none", !name.trim() && "text-muted-foreground")}>
            {name.trim() || "Your name"}
          </span>
        </div>
      )}
    </div>
  );
}
