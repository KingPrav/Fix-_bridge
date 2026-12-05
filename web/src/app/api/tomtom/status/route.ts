import { connection } from "next/server";
import { tomtomKey } from "@/lib/traffic/tomtom";

// Says whether live TomTom data is on. Never returns the key.
export async function GET(): Promise<Response> {
  await connection(); // read the env at request time, not at build
  return Response.json({ live: tomtomKey() != null }, { headers: { "Cache-Control": "no-store" } });
}
