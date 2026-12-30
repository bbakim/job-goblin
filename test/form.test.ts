import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerFor, type Facts } from "../src/apply/answers.ts";
import { fillForm, formUrl, guardSubmit } from "../src/apply/form.ts";
import { loadProfile } from "../src/profile.ts";

const example = loadProfile("profile.example.yaml");
const facts: Facts = {
  contact: {
    name: "Alex Sam Example",
    email: "alex@example.com",
    phone: "+90 555 000 0000",
    location: "Izmir, Türkiye",
    linkedin: "https://www.linkedin.com/in/alex",
    github: "https://github.com/alex",
  },
  profile: {
    ...example,
    notice_weeks: 6,
    application: {
      needs_sponsorship: true,
      country_names: ["TUR", "Turkey"],
      start: "In three months",
      heard_about: "Company careers page",
      gender: "Male",
      ethnicity: "Turkish",
    },
  },
  asOf: "2026-01",
  ask: 60_000,
};
const text = (label: string) => answerFor(label, facts)?.text;
const choice = (label: string, options: string[]) => {
  const answer = answerFor(label, facts);
  return answer ? options.filter(answer.fits) : [];
};

describe("answerFor", () => {
  it.each([
    ["First Name*", "Alex Sam"],
    ["Last Name / Surname", "Example"],
    ["Roughly speaking, what are your salary expectations?✱", "£60,000"],
    ["What is your notice period?", "6 weeks' notice"],
    [
      "What is your notice period / availability to start with us?",
      "6 weeks' notice. In three months",
    ],
    ["How did you first hear about Acme? (LinkedIn, friends)", "Company careers page"],
    ["Link to your LinkedIn profile", "https://www.linkedin.com/in/alex"],
  ])("%s", (label, value) => expect(text(label)).toBe(value));

  it("tells the truth about the right to work", () => {
    const yesNo = ["Yes", "No"];
    expect(
      choice("Do you require sponsorship from Acme to work in the UK?", [
        "Yes I require it",
        "No, I have the right",
      ]),
    ).toEqual(["Yes I require it"]);
    expect(choice("Will you now or in the future require visa sponsorship?", yesNo)).toEqual([
      "Yes",
    ]);
    expect(
      choice(
        "Do you have the legal right to work in the United Kingdom without visa sponsorship?",
        yesNo,
      ),
    ).toEqual(["No"]);
    expect(choice("Are you authorized to work in the location(s) you selected?", yesNo)).toEqual([
      "No",
    ]);
    expect(choice("Are you currently located in the United Kingdom?", yesNo)).toEqual(["No"]);
    expect(
      choice("Please confirm your Right to Work status in the location of this job.", [
        "I'm a citizen",
        "I have a visa and do not need sponsorship",
        "I'd need Acme to sponsor my visa",
      ]),
    ).toEqual(["I'd need Acme to sponsor my visa"]);
  });

  it.each([
    "I certify that my right to work in the UK is stated correctly",
    "By checking this box, I consent to Acme storing my gender",
    "Are you authorized to work in Bulgaria?",
    "Will you require a visa to remain in your current location?",
    "What is your current salary?",
    "Did you hear about the role from one of our employees? If so, who?",
    "Does your gender identity match your sex as registered at birth?",
    "Do you identify as transgender?",
    "Are you Hispanic/Latino?",
    "Have you ever worked for Acme before?",
    "Why do you want to join Acme?",
    "Are you subject to any restrictions with your current employer?",
    "If yes, what is your current visa and status?",
    "Are you a US person?",
  ])("leaves to the user: %s", (label) => expect(text(label)).toBeUndefined());

  it("chooses an ethnicity only when it is named", () => {
    expect(choice("What is your ethnicity?", ["White", "Turkish or Turkish Cypriot"])).toEqual([
      "Turkish or Turkish Cypriot",
    ]);
    expect(choice("What is your ethnicity?", ["White: Other", "Other"])).toEqual([]);
  });
  it("answers nothing about visas when the profile does not say", () => {
    const { application: _, ...profile } = facts.profile;
    expect(answerFor("Do you require visa sponsorship?", { ...facts, profile })).toBeUndefined();
  });
});

it("knows where the form is", () => {
  const job = { board: "acme", externalId: "7", url: "https://acme.com/jobs/7" };
  expect(formUrl({ ...job, source: "greenhouse" })).toBe(
    "https://job-boards.greenhouse.io/embed/job_app?for=acme&token=7",
  );
  expect(formUrl({ ...job, source: "lever" })).toBe("https://acme.com/jobs/7/apply");
  expect(formUrl({ ...job, source: "reed" })).toBeUndefined();
});

// One page with the controls of all three systems.
const PAGE = `<form action="/sent" method="post">
<li class="application-question"><label><div class="application-label">Full name <span>✱</span></div><input name="name" required></label></li>
<li class="application-question"><label><div class="application-label">Resume/CV ✱</div><a><input type="file" name="resume" style="opacity:0"></a></label></li>
<li class="application-question"><div class="application-label">Do you require sponsorship to work in the UK?✱</div>
  <label><input type="radio" name="s" value="y" required>Yes I do</label><label><input type="radio" name="s" value="n">No</label></li>
<li class="application-question"><label><div class="application-label">Current location</div>
  <input class="location-input" id="place"><div class="dropdown-results"></div></label></li>
<div class="field-wrapper"><div class="file-upload" role="group"><div class="upload-label">Cover Letter</div><label for="cl">Attach</label><input type="file" id="cl"></div></div>
<div class="field-wrapper"><label for="q">Are you authorized to work in the country of this job?*</label>
  <input id="q" role="combobox" aria-required="true"><div id="list" hidden><div role="option">Yes</div><div role="option">No</div></div></div>
<div class="field-wrapper"><label for="why">Why Acme?*</label><textarea id="why" required></textarea></div>
<div data-field-path="x"><label class="_required_1">Will you require visa sponsorship?</label><div>
  <button type="button" data-option="yes">Yes</button><button type="button" data-option="no">No</button><input type="checkbox" name="x"></div></div>
<label><input type="checkbox" name="gdpr" required>I consent to the privacy policy</label>
<button type="submit">Submit</button></form>
<script>
document.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); window.sent = (window.sent ?? 0) + 1; });
q.onclick = () => { list.hidden = false; };
for (const o of list.children) o.onclick = () => { q.value = o.textContent; list.hidden = true; };
for (const b of document.querySelectorAll("[data-option]")) b.onclick = () => { b.dataset.pressed = "1"; };
place.oninput = () => { const r = document.querySelector(".dropdown-results"); r.replaceChildren();
  if (place.value === "Izmir") for (const t of ["İzmir, Konak, İzmir, TUR", "İzmir, TUR", "Izmir, USA"]) { const d = document.createElement("div"); d.textContent = t;
    d.onclick = () => { place.value = t; r.replaceChildren(); }; r.append(d); } };
</script>`;

describe("fillForm", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch();
  });
  afterAll(() => browser.close());

  it("fills what is certain, leaves the rest and does not submit", async () => {
    const folder = mkdtempSync(join(tmpdir(), "goblin-"));
    const cv = join(folder, "my-cv.pdf");
    const letter = join(folder, "my-letter.pdf");
    writeFileSync(cv, "cv");
    writeFileSync(letter, "letter");
    const page = await browser.newPage();
    await guardSubmit(page);
    await page.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html; charset=utf-8", body: PAGE }),
    );
    await page.goto("https://form.test/");
    const result = await fillForm(page, facts, { cv, letter, letterText: "Dear" });

    const state = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s) as HTMLInputElement;
      return {
        name: q("[name=name]").value,
        cv: q("[name=resume]").files?.[0]?.name,
        letter: q("#cl").files?.[0]?.name,
        sponsorship: q("[name=s]").checked,
        place: q("#place").value,
        right: q("#q").value,
        pressed: q("[data-pressed]").dataset.option,
        consent: q("[name=gdpr]").checked,
        sent: (window as unknown as { sent?: number }).sent ?? 0,
      };
    });
    expect(state).toEqual({
      name: "Alex Sam Example",
      cv: "my-cv.pdf",
      letter: "my-letter.pdf",
      sponsorship: true,
      place: "İzmir, TUR",
      right: "No",
      pressed: "yes",
      consent: false,
      sent: 0,
    });
    expect(result.open).toEqual([
      { label: "Why Acme?", required: true },
      { label: "I consent to the privacy policy", required: true },
    ]);
    // After that the user can submit.
    await page
      .getByRole("button", { name: "Submit" })
      .evaluate((b) =>
        (b as HTMLButtonElement).form?.dispatchEvent(new Event("submit", { cancelable: true })),
      );
    expect(await page.evaluate(() => (window as unknown as { sent?: number }).sent)).toBe(1);
  }, 30_000);
});
