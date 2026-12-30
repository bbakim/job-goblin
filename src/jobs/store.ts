import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Job, SOURCES, type Source } from "./job.ts";

export interface StoredJob extends Job {
  id: number;
  firstSeen: string;
}

const normal = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|llp|inc|uk|group)\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The same advert on two sites has the same employer and title. */
export const fingerprint = (job: Pick<Job, "company" | "title">) =>
  `${normal(job.company)}|${normal(job.title)}`;

export class JobStore {
  #db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS job (
        id INTEGER PRIMARY KEY,
        source TEXT NOT NULL,
        board TEXT NOT NULL,
        external_id TEXT NOT NULL,
        fingerprint TEXT NOT NULL,
        data TEXT NOT NULL,
        first_seen TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        closed_at TEXT,
        UNIQUE (source, board, external_id)
      ) STRICT`);
  }

  /**
   * Saves what one source returned. An employer board lists every open job, so jobs
   * missing from it are closed. A search result is only a sample, so it closes nothing.
   */
  save(source: Source, board: string, jobs: Job[], now = new Date().toISOString()) {
    const known = this.#db.prepare(
      "SELECT 1 FROM job WHERE source = ? AND board = ? AND external_id = ?",
    );
    const upsert = this.#db.prepare(`
      INSERT INTO job (source, board, external_id, fingerprint, data, first_seen, last_seen)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (source, board, external_id) DO UPDATE SET
        fingerprint = excluded.fingerprint,
        data = CASE WHEN data ->> 'descriptionComplete' AND NOT excluded.data ->> 'descriptionComplete'
          THEN data ELSE excluded.data END,
        last_seen = excluded.last_seen, closed_at = NULL`);
    let added = 0;
    let closed = 0;
    this.#db.exec("BEGIN");
    try {
      for (const job of jobs) {
        if (!known.get(source, board, job.externalId)) added++;
        const data = JSON.stringify(job);
        upsert.run(source, board, job.externalId, fingerprint(job), data, now, now);
      }
      if (board !== "search") {
        closed = Number(
          this.#db
            .prepare(`UPDATE job SET closed_at = ?
              WHERE source = ? AND board = ? AND closed_at IS NULL AND last_seen < ?`)
            .run(now, source, board, now).changes,
        );
      }
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
    return { added, closed };
  }

  /** Jobs of which only the start of the advert is known. */
  incomplete(source: Source, now = Date.now()): StoredJob[] {
    return this.open(now).filter((j) => j.source === source && !j.descriptionComplete);
  }

  update({ id, firstSeen: _, ...job }: StoredJob) {
    this.#db.prepare("UPDATE job SET data = ? WHERE id = ?").run(JSON.stringify(job), id);
  }

  remove(id: number) {
    this.#db.prepare("DELETE FROM job WHERE id = ?").run(id);
  }

  /** Open jobs, newest first. The employer's own board wins over a copy on a job site. */
  open(now = Date.now()): StoredJob[] {
    // A job site never says that an advert is gone, so stop trusting it after two weeks.
    const oldest = new Date(now - 14 * 86_400_000).toISOString();
    const rows = this.#db
      .prepare(`SELECT id, fingerprint, data, first_seen FROM job
        WHERE closed_at IS NULL AND (board <> 'search' OR last_seen >= ?)`)
      .all(oldest);
    const jobs = rows.map((r) => ({
      key: String(r.fingerprint),
      job: {
        ...(JSON.parse(String(r.data)) as Job),
        id: Number(r.id),
        firstSeen: String(r.first_seen),
      },
    }));
    jobs.sort((a, b) => SOURCES.indexOf(a.job.source) - SOURCES.indexOf(b.job.source));
    const owner = new Map<string, Source>();
    return jobs
      .filter(({ key, job }) => {
        // Two adverts with one title on the same site are two openings, so keep both.
        if (!owner.has(key)) owner.set(key, job.source);
        return owner.get(key) === job.source;
      })
      .map(({ job }) => job)
      .sort((a, b) => (b.postedAt ?? b.firstSeen).localeCompare(a.postedAt ?? a.firstSeen));
  }

  get(id: number): StoredJob | undefined {
    const row = this.#db.prepare("SELECT data, first_seen FROM job WHERE id = ?").get(id);
    if (!row) return undefined;
    return { ...(JSON.parse(String(row.data)) as Job), id, firstSeen: String(row.first_seen) };
  }

  close() {
    this.#db.close();
  }
}
