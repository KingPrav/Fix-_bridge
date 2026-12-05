// Read-only access to data/bridges/bridges.sqlite via Node's built-in node:sqlite.
// Server only: never import this from a client component.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const globalForDb = globalThis as unknown as { __bridgesDb?: DatabaseSync };

export function dbPath(): string {
  return process.env.BRIDGES_DB ?? path.join(process.cwd(), "..", "data", "bridges", "bridges.sqlite");
}

export function getDb(): DatabaseSync {
  if (!globalForDb.__bridgesDb) {
    globalForDb.__bridgesDb = new DatabaseSync(dbPath(), { readOnly: true });
  }
  return globalForDb.__bridgesDb;
}

export type Row = Record<string, unknown>;

export function all(sql: string, ...params: (string | number | null)[]): Row[] {
  return getDb().prepare(sql).all(...params) as Row[];
}
