import { NextResponse, type NextRequest } from "next/server";
import { getBridge } from "@/lib/bridges";

// With cacheComponents the bridge page streams its shell before the id lookup
// runs, so notFound() there can only send a 200. Check the id here, before the
// response starts, and rewrite unknown ids to an unmatched path so Next serves
// its not-found page with a real 404.
export function proxy(request: NextRequest) {
  const raw = request.nextUrl.pathname.split("/")[2] ?? "";
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {}
  if (getBridge(id)) return NextResponse.next();
  return NextResponse.rewrite(new URL("/bridges/_unknown/404", request.url));
}

export const config = {
  matcher: "/bridges/:id",
};
