import { parseArgs } from "node:util";
import { type Browser, chromium } from "playwright";
import { fillForm, formUrl, guardSubmit, type Result } from "./form.ts";
import { isPrepared, loadApplication, readLetter, writeApplication } from "./prepare.ts";

const USAGE = `Usage: npm run apply:prepare -- <job id> [options]
       npm run apply:open -- <job id> [options]
  --note <text>       own sentences about this employer, added to the letter
  --as-of <YYYY-MM>   show titles held in this month (default: now)
  --check             apply:open only: fill the form without a window, attach no files and
                      send nothing, to see which questions are left
apply:prepare writes the CV, the cover letter and a summary to output/<id>-<company>/.
apply:open fills in the form in a browser window. You check it and press submit yourself.`;

function report({ filled, open }: Result) {
  console.log(`\nFilled in (${filled.length}):`);
  for (const f of filled) console.log(`  ${f.label.slice(0, 80)}: ${f.value.slice(0, 80)}`);
  const print = (title: string, items: Result["open"]) => {
    if (items.length > 0) console.log(`\n${title} (${items.length}):`);
    for (const f of items) console.log(`  ${f.label.slice(0, 150)}`);
  };
  print(
    "Required, yours to answer",
    open.filter((f) => f.required),
  );
  print(
    "Optional, left empty",
    open.filter((f) => !f.required),
  );
}

/** Ashby loads its form and its list of places with POST requests, so allow only those. */
const isRead = (method: string, url: string) =>
  method === "GET" ||
  method === "HEAD" ||
  method === "OPTIONS" ||
  /[?&]op=Api(JobPosting|Organization|AutocompleteGeoLocation)/.test(url);

const launchWindow = (): Promise<Browser> => {
  const options = { headless: false, args: ["--start-maximized"] };
  return chromium.launch({ ...options, channel: "chrome" }).catch(() => chromium.launch(options));
};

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
      check: { type: "boolean", default: false },
    },
  });
  const [command, idText] = positionals;
  const id = Number(idText);
  const asOf = values["as-of"];
  const known = command === "prepare" || command === "open";
  if (!known || !Number.isInteger(id) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(asOf))
    throw new Error(USAGE);

  const app = loadApplication(id, values);
  if (command === "prepare") {
    console.log(`${await writeApplication(app, asOf, values.note)}\n\nWrote ${app.folder}`);
    return;
  }

  const url = formUrl(app.job);
  if (!url) {
    throw new Error(`Apply for this one by hand, the site needs an account: ${app.job.url}
The files come from: npm run apply:prepare -- ${id}`);
  }
  const facts = { contact: app.contact, profile: app.profile, asOf, ask: app.score.ask };
  if (values.check) {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.route("**/*", (route) =>
        isRead(route.request().method(), route.request().url()) ? route.continue() : route.abort(),
      );
      await guardSubmit(page);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      report(await fillForm(page, facts));
      console.log("\nThis was a check: no files attached, nothing sent.");
    } finally {
      await browser.close();
    }
    return;
  }

  // Files that already exist may hold a note or own changes, so keep them.
  if (values.note || !isPrepared(app)) await writeApplication(app, asOf, values.note);
  console.log(`Using the files in ${app.folder}`);
  const browser = await launchWindow();
  const page = await browser.newPage({ viewport: null });
  await guardSubmit(page);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const { cv, letter } = app.files;
  report(await fillForm(page, facts, { cv, letter, letterText: readLetter(app) }));
  console.log(`
Nothing has been submitted. Check every field, answer the marked ones and press submit yourself.
Close the browser window when you are done.`);
  await page.waitForEvent("close", { timeout: 0 });
  await browser.close();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
