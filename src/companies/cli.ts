import { existsSync, readFileSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { JobStore, type StoredJob } from "../jobs/store.ts";
import { CompaniesHouse } from "./companiesHouse.ts";
import { basisOf, type Company, companyKey, lookUp, sectorsOf, sizeOf } from "./company.ts";
import { downloadSponsors, SponsorIndex } from "./sponsors.ts";
import { CompanyStore } from "./store.ts";

const USAGE = `Usage:
  npm run companies:update         look up the employers of all open jobs
      -- --refresh                 all of them; without it only new employers, those
                                   not checked for 30 days and changes in companies.yaml
  npm run companies:list           show the company table
      -- --match confirmed|likely|unclear|none|agency`;

const knownSchema = z.strictObject({
  legal_names: z.record(z.string(), z.string()),
  agencies: z.array(z.string()),
});

async function update(store: CompanyStore, employers: Map<string, StoredJob[]>, refresh: boolean) {
  if (existsSync(".env")) loadEnvFile(".env");
  const key = process.env.COMPANIES_HOUSE_API_KEY?.trim();
  if (!key) throw new Error("COMPANIES_HOUSE_API_KEY is missing in .env");
  const yaml = knownSchema.parse(parse(readFileSync("companies.yaml", "utf8")));
  const employerFacts = { legalNames: yaml.legal_names, agencies: yaml.agencies };

  let sponsors = store.sponsors(7);
  if (!sponsors) {
    sponsors = await downloadSponsors();
    store.saveSponsors(sponsors);
    console.log(`Sponsor register: ${sponsors.length} Skilled Worker sponsors.`);
  }
  const index = new SponsorIndex(sponsors);
  const house = new CompaniesHouse(key);
  const known = refresh ? new Map<string, Company>() : store.companies(30);
  const outdated = [...employers].filter(([k]) => {
    const row = known.get(k);
    return !row || (row.basis ?? "") !== basisOf(k, employerFacts);
  });
  const queue = outdated.values();
  let done = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const [employer, jobs] of queue) {
        try {
          const company = await lookUp(employer, jobs, employerFacts, index, house);
          store.save({ ...company, basis: basisOf(employer, employerFacts) });
          done++;
        } catch (error) {
          failed++;
          console.error(`${employer}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }),
  );
  console.log(
    `${done} companies looked up, ${failed} failed, ${employers.size - outdated.length} already known.`,
  );
  if (failed > 0 && done === 0) throw new Error("No company could be looked up.");
}

const SPONSOR_TEXT: Record<Company["sponsor"], string> = {
  yes: "sponsor licence",
  "not-a-rated": "licence, but not A-rated",
  "not-found": "no licence found",
  unclear: "licence unclear",
};

function list(store: CompanyStore, employers: Map<string, StoredJob[]>, match?: string) {
  const rows = [...store.companies().values()]
    .map((c) => ({ c, jobs: employers.get(c.key)?.length ?? 0 }))
    .filter(({ c, jobs }) => jobs > 0 && (match ? c.match === match : c.match !== "agency"))
    .sort((a, b) => b.jobs - a.jobs || a.c.name.localeCompare(b.c.name));
  for (const { c, jobs } of rows) {
    const r = c.record;
    console.log(`${c.name} | ${jobs} jobs | ${SPONSOR_TEXT[c.sponsor]} | match: ${c.match}`);
    if (r) {
      const staff = r.employees
        ? `${r.employees.count} employees (${r.employees.date.slice(0, 4)})`
        : "employees unknown";
      console.log(`    ${r.legalName} (${r.number}), since ${r.founded?.slice(0, 4) ?? "?"}`);
      console.log(`    ${sizeOf(r)}, ${staff}; ${sectorsOf(r).join(", ") || "sector unknown"}`);
      console.log(
        `    owners: ${r.owners.join("; ") || "none registered"}; ${r.directors.length} directors`,
      );
    }
    if (c.candidates.length > 0) console.log(`    could be: ${c.candidates.join("; ")}`);
  }
  console.log(`${rows.length} companies.`);
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: "string", default: "data/jobs.sqlite" },
      refresh: { type: "boolean", default: false },
      match: { type: "string" },
    },
  });
  const [command] = positionals;
  if (command !== "update" && command !== "list") throw new Error(USAGE);

  const jobStore = new JobStore(values.db);
  const employers = Map.groupBy(jobStore.open(), companyKey);
  jobStore.close();
  const store = new CompanyStore(values.db);
  try {
    if (command === "update") await update(store, employers, values.refresh);
    else list(store, employers, values.match);
  } finally {
    store.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
