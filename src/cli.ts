import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { renderCv } from "./cv/html.ts";
import { htmlToPdf } from "./cv/pdf.ts";
import { tailor } from "./cv/tailor.ts";
import { loadContact } from "./env.ts";
import { loadProfile } from "./profile.ts";

const USAGE = `Usage: npm run cv -- [options]
  --job <file>      text of a job advert to tailor the CV to
  --profile <file>  default: profile.yaml
  --env <file>      default: .env
  --out <file>      default: output/cv.pdf
  --as-of <YYYY-MM> show titles held in this month (default: now)`;

const MAX_PAGES = 2;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      job: { type: "string" },
      profile: { type: "string", default: "profile.yaml" },
      env: { type: "string", default: ".env" },
      out: { type: "string", default: "output/cv.pdf" },
      "as-of": { type: "string", default: new Date().toISOString().slice(0, 7) },
    },
  });
  if (positionals[0] !== "cv") throw new Error(USAGE);
  const asOf = values["as-of"];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(asOf)) throw new Error("--as-of must be YYYY-MM");

  const profile = loadProfile(values.profile);
  const jobText = values.job ? readFileSync(values.job, "utf8") : "";
  const cv = tailor(profile, jobText, asOf);
  const { pdf, pages } = await htmlToPdf(renderCv(loadContact(values.env), cv));
  if (pages > MAX_PAGES) {
    throw new Error(`The CV has ${pages} pages, the limit is ${MAX_PAGES}. Lower max_bullets.`);
  }

  mkdirSync(dirname(values.out), { recursive: true });
  writeFileSync(values.out, pdf);
  console.log(`Wrote ${values.out} (${pages} page${pages === 1 ? "" : "s"})`);
  if (values.job) console.log(`Matched skills: ${cv.matched.join(", ") || "none"}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
