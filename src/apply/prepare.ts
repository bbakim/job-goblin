import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

export interface Paths {
  db: string;
  profile: string;
  env: string;
  out: string;
}

/** Everything known about one application. Writes nothing. */
export function loadApplication(id: number, paths: Paths) {
  const jobStore = new JobStore(paths.db);
  const job = jobStore.get(id);
  const openJobs = jobStore.open();
  jobStore.close();
  if (!job) throw new Error(`No job #${id}`);
  const companyStore = new CompanyStore(paths.db);
  const company = companyStore.companies().get(companyKey(job));
  companyStore.close();

  const profile = loadProfile(paths.profile);
  const contact = loadContact(paths.env);
  const legalName = company?.match === "confirmed" ? company.sponsorName : undefined;
  const companyName = displayName(job.company, job.description, legalName);
  const folder = join(paths.out, `${id}-${slug(companyName)}`);
  const file = slug(contact.name.normalize("NFD").replace(/ı/g, "i"));
  return {
    job,
    company,
    companyName,
    profile,
    contact,
    score: scoreJob(job, company, profile, salaryModelOf(openJobs)),
    isOpen: openJobs.some((j) => j.id === id),
    folder,
    files: {
      cv: join(folder, `${file}-cv.pdf`),
      letter: join(folder, `${file}-cover-letter.pdf`),
      letterText: join(folder, "cover-letter.txt"),
    },
  };
}
export type Application = ReturnType<typeof loadApplication>;

export const isPrepared = ({ files }: Application) => Object.values(files).every(existsSync);
export const readLetter = ({ files }: Application) => readFileSync(files.letterText, "utf8").trim();

/** Writes the CV, the letter and a summary. Returns the summary. */
export async function writeApplication(app: Application, asOf: string, note?: string) {
  const { job, company, companyName, profile, contact, score, files, folder } = app;
  const agency = company?.match === "agency";
  const letter = writeLetter(profile, { job, companyName, agency, asOf, note });
  const cv = tailor(profile, `${job.title}\n${job.description}`, asOf);
  const [cvPdf, letterPdf] = await Promise.all([
    htmlToPdf(renderCv(contact, cv)),
    htmlToPdf(letterHtml(letter, contact)),
  ]);
  if (cvPdf.pages > 2) throw new Error(`The CV has ${cvPdf.pages} pages, the limit is 2.`);
  if (letterPdf.pages > 1) throw new Error("The cover letter is longer than one page.");

  const warnings = [
    ...(app.isOpen ? [] : ["The advert is closed, or a copy of another one."]),
    ...(job.descriptionComplete
      ? []
      : ["Only the start of the advert was available. Read it in full first."]),
    ...(score.route === "now" ? [] : [`Visa: ${score.reasons.at(-1)?.replace("visa: ", "")}.`]),
    ...(note ? [] : ["The letter says nothing specific about the employer. Add it with --note."]),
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

  mkdirSync(folder, { recursive: true });
  writeFileSync(files.cv, cvPdf.pdf);
  writeFileSync(files.letter, letterPdf.pdf);
  writeFileSync(files.letterText, `${letterText(letter, contact)}\n`);
  writeFileSync(join(folder, "summary.txt"), `${summary}\n`);
  return summary;
}
