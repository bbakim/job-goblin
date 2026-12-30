import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { companyKey } from "../companies/company.ts";
import { CompanyStore } from "../companies/store.ts";
import { renderCv } from "../cv/html.ts";
import { htmlToPdf } from "../cv/pdf.ts";
import { tailor } from "../cv/tailor.ts";
import { loadContact } from "../env.ts";
import { JobStore } from "../jobs/store.ts";
import { loadProfile } from "../profile.ts";
import { salaryModelOf } from "../scoring/salary.ts";
import { scoreJob } from "../scoring/score.ts";
import { displayName, letterHtml, letterText, writeLetter } from "./letter.ts";

const USAGE = `Usage: npm run apply:prepare -- <job id> [options]
  --note <text>       own sentences about this employer, added to the letter
  --as-of <YYYY-MM>   show titles held in this month (default: now)
Writes the CV, the cover letter and a summary to output/<id>-<company>/. Sends nothing.`;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      db: { type: "string", default: "data/jobs.sqlite" },
      profile: { type: "string", default: "profile.yaml" },
      env: { type: "string", default: ".env" },
      out: { type: "string", default: "output" },
      note: { type: "string" },
      "as-of": { type: "string", default: new Date().toISOString().slice(0, 7) },
    },
  });
  const id = Number(positionals[0]);
  const asOf = values["as-of"];
  if (!Number.isInteger(id) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(asOf)) throw new Error(USAGE);

  const jobStore = new JobStore(values.db);
  const job = jobStore.get(id);
  const openJobs = jobStore.open();
  jobStore.close();
  if (!job) throw new Error(`No job #${id}`);
  const companyStore = new CompanyStore(values.db);
  const company = companyStore.companies().get(companyKey(job));
  companyStore.close();

  const profile = loadProfile(values.profile);
  const contact = loadContact(values.env);
  const score = scoreJob(job, company, profile, salaryModelOf(openJobs));
  const legalName = company?.match === "confirmed" ? company.sponsorName : undefined;
  const companyName = displayName(job.company, job.description, legalName);
  const letter = writeLetter(profile, {
    job,
    companyName,
    agency: company?.match === "agency",
    asOf,
    note: values.note,
  });
  const cv = tailor(profile, `${job.title}\n${job.description}`, asOf);
  const [cvPdf, letterPdf] = await Promise.all([
    htmlToPdf(renderCv(contact, cv)),
    htmlToPdf(letterHtml(letter, contact)),
  ]);
  if (cvPdf.pages > 2) throw new Error(`The CV has ${cvPdf.pages} pages, the limit is 2.`);
  if (letterPdf.pages > 1) throw new Error("The cover letter is longer than one page.");

  const warnings = [
    ...(openJobs.some((j) => j.id === id)
      ? []
      : ["The advert is closed, or a copy of another one."]),
    ...(job.descriptionComplete
      ? []
      : ["Only the start of the advert was available. Read it in full first."]),
    ...(score.route === "now" ? [] : [`Visa: ${score.reasons.at(-1)?.replace("visa: ", "")}.`]),
    ...(values.note
      ? []
      : ["The letter says nothing specific about the employer. Add it with --note."]),
  ];
  const summary = [
    `${job.title} | ${companyName}`,
    job.url,
    `Score: ${score.total}`,
    ...score.reasons,
    ...(score.ask ? [`Salary to ask for: £${score.ask.toLocaleString("en-GB")}`] : []),
    ...(profile.notice_weeks ? [`Notice period: ${profile.notice_weeks} weeks`] : []),
    ...warnings.map((w) => `CHECK: ${w}`),
  ].join("\n");

  const folder = join(values.out, `${id}-${slug(companyName)}`);
  mkdirSync(folder, { recursive: true });
  const file = slug(contact.name.normalize("NFD").replace(/ı/g, "i"));
  writeFileSync(join(folder, `${file}-cv.pdf`), cvPdf.pdf);
  writeFileSync(join(folder, `${file}-cover-letter.pdf`), letterPdf.pdf);
  writeFileSync(join(folder, "cover-letter.txt"), `${letterText(letter, contact)}\n`);
  writeFileSync(join(folder, "summary.txt"), `${summary}\n`);
  console.log(`${summary}\n\nWrote ${folder}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
