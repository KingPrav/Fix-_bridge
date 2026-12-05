// The dispatch simulation's input (Simulated crews and work orders, workflow jobs, storms),
// fetched by the browser worker when the user re-runs with changed parameters.
import { getSimInput } from "@/lib/sim/load";

export async function GET() {
  const input = await getSimInput();
  return Response.json(input, { headers: { "Cache-Control": "public, max-age=3600" } });
}
