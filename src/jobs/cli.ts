import { existsSync, readFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { companyKey } from "../companies/company.ts";
import { CompanyStore } from "../companies/store.ts";
import { isCourseAdvert, isUkLocation, levelOf } from "./classify.ts";
import { getJson, planTasks, runTasks } from "./fetch.ts";
import type { Salary } from "./job.ts";
import { reedDetailRequest, withReedDetail } from "./sources.ts";
import { JobStore } from "./store.ts";

const USAGE = `Usage:
  npm run jobs:fetch             download open UK developer jobs
  npm run jobs:list              show mid-level jobs, newest first
      -- --level junior|mid|senior|all  --search <text>  --limit <n>
         --sponsor (licensed employers only)  --contract (day and hour rates)
  npm run jobs:show -- <id>      print one advert, e.g. to save it for "npm run cv"`;

const names = z.array(z.string()).default([]);
const boardsSchema = z.strictObject({ greenhouse: names, lever: names, ashby: names });

/** Reed's search returns only the start of an advert, so read the new ones in full. */
async function completeReed(store: JobStore, key: string) {
  const queue = store.incomplete("reed").values();
  let failed = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (const job of queue) {
        try {
          const full = {
            ...job,
            ...withReedDetail(job, await getJson(reedDetailRequest(key, job.externalId))),
          };
          if (isCourseAdvert(full.description)) store.remove(job.id);
          else store.update(full);
        } catch {
          failed++;
        }
      }
    }),
  );
  if (failed > 0) console.error(`reed: ${failed} adverts could not be read in full.`);
}

async function fetchJobs(store: JobStore) {
  if (existsSync(".env")) loadEnvFile(".env");
  const tasks = planTasks(
    boardsSchema.parse(parse(readFileSync("boards.yaml", "utf8"))),
    process.env,
  );
  for (const source of ["reed", "adzuna"] as const) {
    if (!tasks.some((t) => t.source === source)) console.log(`${source}: skipped, no key in .env`);
  }
  const results = await runTasks(tasks);
  let added = 0;
  let closed = 0;
  for (const { task, jobs, error } of results) {
    if (!jobs) {
      console.error(`${task.source}/${task.board}: ${error}`);
      continue;
    }
    const saved = store.save(task.source, task.board, jobs);
    added += saved.added;
    closed += saved.closed;
  }
  const reedKey = process.env.REED_API_KEY?.trim();
  if (reedKey) await completeReed(store, reedKey);
  const failed = results.filter((r) => !r.jobs).length;
  console.log(
    `${results.length - failed} of ${results.length} requests worked. ` +
      `${added} new, ${closed} closed, ${store.open().length} open jobs.`,
  );
  if (failed === results.length) throw new Error("No source could be reached.");
}

const pounds = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
function formatSalary(salary: Salary | undefined) {
  if (!salary) return "salary not given";
  const range = [salary.min, salary.max].flatMap((n) => (n ? [pounds(n)] : []));
  const per = salary.period === "year" ? "" : ` per ${salary.period}`;
  return [...new Set(range)].join(" - ") + per + (salary.predicted ? " (site's guess)" : "");
}

interface ListOptions {
  level: string;
  search?: string;
  limit: number;
  sponsor: boolean;
  contract: boolean;
  db: string;
}

function listJobs(store: JobStore, options: ListOptions) {
  const search = options.search?.toLowerCase();
  const companyStore = new CompanyStore(options.db);
  const companies = companyStore.companies();
  companyStore.close();
  const jobs = store
    .open()
    .filter((j) => (j.contract ?? (j.salary?.period ?? "year") !== "year") === options.contract)
    .filter((j) => !options.sponsor || companies.get(companyKey(j))?.sponsor === "yes")
    .filter((j) => options.level === "all" || levelOf(j.title) === options.level)
    .filter(
      (j) => !search || `${j.title} ${j.company} ${j.description}`.toLowerCase().includes(search),
    );
  for (const j of jobs.slice(0, options.limit)) {
    const places = j.locations.filter(isUkLocation).join(" / ");
    const company = companies.get(companyKey(j));
    const note =
      company?.match === "agency" ? " (agency)" : company?.sponsor === "yes" ? " (sponsor)" : "";
    console.log(
      `#${j.id} ${j.title} | ${j.company}${note} | ${places} | ${formatSalary(j.salary)}`,
    );
    console.log(`    ${(j.postedAt ?? j.firstSeen).slice(0, 10)}  ${j.url}`);
  }
  console.log(`${Math.min(jobs.length, options.limit)} of ${jobs.length} jobs shown.`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: "string", default: "data/jobs.sqlite" },
      level: { type: "string", default: "mid" },
      search: { type: "string" },
      limit: { type: "string", default: "30" },
      sponsor: { type: "boolean", default: false },
      contract: { type: "boolean", default: false },
    },
  });
  const [command, id] = positionals;
  const limit = Number(values.limit);
  if (!["fetch", "list", "show"].includes(command ?? "")) throw new Error(USAGE);
  if (!["junior", "mid", "senior", "all"].includes(values.level) || !(limit > 0)) {
    throw new Error(USAGE);
  }

  const store = new JobStore(values.db);
  try {
    if (command === "fetch") await fetchJobs(store);
    else if (command === "list") {
      listJobs(store, {
        level: values.level,
        limit,
        sponsor: values.sponsor,
        contract: values.contract,
        db: values.db,
        ...(values.search && { search: values.search }),
      });
    } else {
      const job = store.get(Number(id));
      if (!job) throw new Error(`No job #${id}`);
      console.log(`${job.title}\n${job.company}\n${job.url}\n\n${job.description}`);
    }
  } finally {
    store.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
