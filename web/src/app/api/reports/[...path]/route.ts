import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { resolveReportPath } from "@/lib/reports";


export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path: segments } = await params;
  const file = resolveReportPath(segments);
  if (!file) return new Response("Not found", { status: 404 });

  const { size } = fs.statSync(file);
  const name = path.basename(file).replace(/[^\w.-]/g, "_");
  const body = Readable.toWeb(fs.createReadStream(file)) as ReadableStream<Uint8Array>;
  return new Response(body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(size),
      "Content-Disposition": `inline; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
