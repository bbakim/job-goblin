import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Company } from "./company.ts";
import type { Sponsor } from "./sponsors.ts";

const DAY = 86_400_000;

/** Shares the SQLite file with the job store. */
export class CompanyStore {
  #db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS company (
        key TEXT PRIMARY KEY, data TEXT NOT NULL, checked_at INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS sponsor (
        name TEXT NOT NULL, town TEXT NOT NULL, a_rated INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS sponsor_update (at INTEGER NOT NULL) STRICT`);
  }

  sponsors(maxAgeDays: number, now = Date.now()): Sponsor[] | undefined {
    const at = Number(this.#db.prepare("SELECT max(at) AS at FROM sponsor_update").get()?.at ?? 0);
    if (now - at > maxAgeDays * DAY) return undefined;
    return this.#db
      .prepare("SELECT name, town, a_rated FROM sponsor")
      .all()
      .map((r) => ({ name: String(r.name), town: String(r.town), aRated: r.a_rated === 1 }));
  }

  saveSponsors(sponsors: Sponsor[], now = Date.now()) {
    this.#db.exec("BEGIN");
    try {
      this.#db.exec("DELETE FROM sponsor; DELETE FROM sponsor_update");
      const insert = this.#db.prepare("INSERT INTO sponsor VALUES (?, ?, ?)");
      for (const s of sponsors) insert.run(s.name, s.town, s.aRated ? 1 : 0);
      this.#db.prepare("INSERT INTO sponsor_update VALUES (?)").run(now);
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  save(company: Company, now = Date.now()) {
    this.#db
      .prepare("INSERT OR REPLACE INTO company VALUES (?, ?, ?)")
      .run(company.key, JSON.stringify(company), now);
  }

  /** Companies checked within the given time, by key. */
  companies(maxAgeDays = Number.POSITIVE_INFINITY, now = Date.now()): Map<string, Company> {
    const rows = this.#db.prepare("SELECT data, checked_at FROM company").all();
    return new Map(
      rows
        .filter((r) => now - Number(r.checked_at) <= maxAgeDays * DAY)
        .map((r) => JSON.parse(String(r.data)) as Company)
        .map((c) => [c.key, c]),
    );
  }

  close() {
    this.#db.close();
  }
}
