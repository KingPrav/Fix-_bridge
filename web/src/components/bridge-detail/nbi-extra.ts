// Server only. A few NBI inventory items the shared BridgeSummary does not carry
// (district, owner, maintenance responsibility, NHS flag), read straight from
// derived_bridges through the read-only lib/db connection.
import { cacheLife } from "next/cache";
import { all } from "@/lib/db";

// FHWA Recording and Coding Guide (1995), Items 21 and 22.
const AGENCY: Record<string, string> = {
  "01": "State highway agency (MassDOT)",
  "02": "County highway agency",
  "03": "Town or township highway agency",
  "04": "City or municipal highway agency",
  "11": "State park, forest or reservation agency",
  "12": "Local park, forest or reservation agency",
  "21": "Other state agency",
  "25": "Other local agency",
  "26": "Private (other than railroad)",
  "27": "Railroad",
  "31": "State toll authority",
  "32": "Local toll authority",
  "60": "Other federal agency",
};

export interface NbiExtra {
  district: string | null; // Item 2, e.g. "6"
  owner: string | null; // Item 22, decoded
  maintainer: string | null; // Item 21, decoded
  nhs: boolean; // Item 104 = 1
}

const decode = (v: unknown) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return AGENCY[s.padStart(2, "0")] ?? `Code ${s}`;
};

export async function getNbiExtra(id: string): Promise<NbiExtra> {
  "use cache";
  cacheLife("max");
  const [r] = all(
    `SELECT HIGHWAY_DISTRICT_002, OWNER_022, MAINTENANCE_021, HIGHWAY_SYSTEM_104
       FROM derived_bridges WHERE trim(STRUCTURE_NUMBER_008) = ? LIMIT 1`,
    id.trim(),
  );
  if (!r) return { district: null, owner: null, maintainer: null, nhs: false };
  const district = String(r.HIGHWAY_DISTRICT_002 ?? "").trim();
  return {
    district: district ? String(Number(district)) : null,
    owner: decode(r.OWNER_022),
    maintainer: decode(r.MAINTENANCE_021),
    nhs: String(r.HIGHWAY_SYSTEM_104 ?? "").trim() === "1",
  };
}
