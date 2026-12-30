import { parseArgs } from "node:util";
import { companyKey } from "../companies/company.ts";
import { CompanyStore } from "../companies/store.ts";
import { isUkLocation, levelOf } from "../jobs/classify.ts";
import { fingerprint, JobStore } from "../jobs/store.ts";
import { loadProfile } from "../profile.ts";
import { regionOf } from "./region.ts";
import { SalaryModel } from "./salary.ts";
import { scoreJob } from "./score.ts";

const USAGE = `Usage: npm run jobs:rank -- [options]
  --visa now|later|unsuitable   now: with sponsorship, later: with a partner's visa
  --search <text>               only adverts with this text
  --place <text>                only locations or areas with this text, e.g. manchester
  --limit <n>                   default: 20`;
const ROUTE_TEXT = {
  now: "sponsorship now",
  later: "partner visa later",
  unsuitable: "unsuitable",
};

function main() {
  const { values } = parseArgs({
    options: {
      db: { type: "string", default: "data/jobs.sqlite" },
      profile: { type: "string", default: "profile.yaml" },
      visa: { type: "string" },
      search: { type: "string", default: "" },
      place: { type: "string", default: "" },
      limit: { type: "string", default: "20" },
    },
  });
  const limit = Number(values.limit);
  if (!(limit > 0) || (values.visa && !Object.hasOwn(ROUTE_TEXT, values.visa))) {
    throw new Error(USAGE);
  }
  const profile = loadProfile(values.profile);
  const jobStore = new JobStore(values.db);
  const jobs = jobStore.open();
  jobStore.close();
  const companyStore = new CompanyStore(values.db);
  const companies = companyStore.companies();
  companyStore.close();

  const places = (locations: string[]) => locations.filter(isUkLocation);
  const model = new SalaryModel(
    jobs.flatMap((j) =>
      j.salary
        ? [
            {
              key: fingerprint(j),
              region: regionOf(places(j.locations)),
              level: levelOf(j.title),
              salary: j.salary,
            },
          ]
        : [],
    ),
  );
  const has = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());
  const ranked = jobs
    .filter((j) => has(`${j.title} ${j.company} ${j.description}`, values.search))
    .filter((j) => has(`${j.locations.join(" ")} ${regionOf(places(j.locations))}`, values.place))
    .map((job) => ({ job, score: scoreJob(job, companies.get(companyKey(job)), profile, model) }))
    .filter(({ score }) => !values.visa || score.route === values.visa)
    .sort((a, b) => b.score.total - a.score.total);

  for (const { job, score } of ranked.slice(0, limit)) {
    const ask = score.ask ? ` | ask for £${score.ask.toLocaleString("en-GB")}` : "";
    console.log(
      `${score.total}  #${job.id} ${job.title} | ${job.company.trim()} | ${places(job.locations).join(" / ")}`,
    );
    console.log(`    ${ROUTE_TEXT[score.route]}${ask}`);
    console.log(`    ${score.reasons.join("\n    ")}`);
    console.log(`    ${job.url}`);
  }
  const count = (route: string) => ranked.filter((r) => r.score.route === route).length;
  console.log(
    `${Math.min(limit, ranked.length)} of ${ranked.length} jobs shown: ${count("now")} with sponsorship now, ${count("later")} later, ${count("unsuitable")} unsuitable.`,
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
