import type { Locator, Page } from "playwright";
import type { Job } from "../jobs/job.ts";
import { type Answer, answerFor, cleanLabel, type Facts } from "./answers.ts";

export interface Field {
  id: string;
  kind: "text" | "file" | "select" | "combobox" | "choice" | "buttons";
  label: string;
  required: boolean;
  options: string[];
}
export interface Documents {
  cv: string;
  letter: string;
  letterText: string;
}
export interface Result {
  filled: { label: string; value: string }[];
  open: { label: string; required: boolean }[];
}

/** The page with the form, or undefined for sites that need an account. */
export function formUrl(job: Pick<Job, "source" | "board" | "externalId" | "url">) {
  const url = job.url.replace(/\/$/, "");
  if (job.source === "lever") return `${url}/apply`;
  if (job.source === "ashby") return `${url}/application`;
  if (job.source !== "greenhouse") return undefined;
  // Some employers show the form inside their own site. This is the same form by itself.
  return new URL(url).hostname.endsWith("greenhouse.io")
    ? url
    : `https://job-boards.greenhouse.io/embed/job_app?for=${job.board}&token=${job.externalId}`;
}

/** Runs in the page: numbers the form controls that are not numbered yet and describes them. */
function describeFields(): Field[] {
  const fields: Field[] = [];
  const state = window as unknown as { goblinCount?: number };
  const text = (e: Element | null | undefined) =>
    (e?.textContent ?? "").replace(/\s+/g, " ").trim();
  const mark = (elements: Element[]) => {
    state.goblinCount = (state.goblinCount ?? 0) + 1;
    for (const e of elements) e.setAttribute("data-goblin", String(state.goblinCount));
    return String(state.goblinCount);
  };
  const controls = document.querySelectorAll<HTMLInputElement>("input, textarea, select");
  for (const el of controls) {
    if (el.hasAttribute("data-goblin") || el.disabled || el.getAttribute("aria-hidden") === "true")
      continue;
    if (["hidden", "search", "submit", "button", "password"].includes(el.type)) continue;
    const isChoice = el.type === "radio" || el.type === "checkbox";
    if (!isChoice && el.type !== "file" && el.getClientRects().length === 0) continue;
    if (el.name === "g-recaptcha-response" || el.name === "h-captcha-response") continue;

    const box = el.closest(
      "[data-field-path], .application-question, .file-upload, fieldset, .field-wrapper",
    );
    // Ashby has a second upload that reads a CV to fill the form. Leave it alone.
    if (el.type === "file" && !box) continue;
    const boxLabel =
      box?.querySelector("legend, .application-label, .upload-label") ??
      box?.querySelector("label");
    const buttons = [...(box?.querySelectorAll("button[data-option]") ?? [])];
    const group =
      isChoice && el.name
        ? [...controls].filter((c) => c.type === el.type && c.name === el.name)
        : [el];

    let kind: Field["kind"] = "text";
    let options: string[] = [];
    let elements: Element[] = [el];
    let labelElement: Element | null | undefined = boxLabel;
    if (buttons.length > 0) {
      kind = "buttons";
      options = buttons.map(text);
      elements = [el, ...buttons];
    } else if (isChoice) {
      kind = "choice";
      options = group.map((c) => text(c.labels?.[0]) || c.value);
      elements = group;
      if (group.length === 1) labelElement = el.labels?.[0] ?? boxLabel;
    } else if (el.type === "file") {
      kind = "file";
    } else {
      if (el.tagName === "SELECT") {
        kind = "select";
        options = [...(el as unknown as HTMLSelectElement).options].map((o) => o.text.trim());
      } else if (
        el.getAttribute("role") === "combobox" ||
        el.classList.contains("location-input")
      ) {
        kind = "combobox";
      }
      const inLever = box?.classList.contains("application-question");
      labelElement = inLever ? boxLabel : (el.labels?.[0] ?? boxLabel);
    }
    const label = text(labelElement) || el.getAttribute("aria-label") || "";
    const required =
      group.some((c) => c.required) ||
      el.getAttribute("aria-required") === "true" ||
      box?.getAttribute("aria-required") === "true" ||
      /[*✱]/.test(label) ||
      /(^|[_ ])required/i.test(labelElement?.className ?? "");
    fields.push({ id: mark(elements), kind, label, required, options });
  }
  return fields;
}

const only = (options: string[], answer: Answer) => {
  const fitting = options.flatMap((o, i) =>
    answer.fits(o.replace(/\s+/g, " ").trim()) ? [i] : [],
  );
  return fitting.length === 1 ? fitting[0] : undefined;
};

async function fillCombobox(page: Page, input: Locator, answer: Answer) {
  const options = page.locator('[role="option"]:visible, .dropdown-results > *:visible');
  await input.click();
  // Place lists load while typing. Other lists show everything at once.
  for (const search of answer.searches ?? [undefined]) {
    if (search) {
      await input.fill("");
      await input.pressSequentially(search, { delay: 40 });
    }
    await options
      .first()
      .waitFor({ timeout: search ? 5000 : 2000 })
      .catch(() => {});
    if (search) await page.waitForTimeout(700);
    const texts = (await options.allInnerTexts()).map((t) => t.trim());
    const fitting = texts.filter(answer.fits).sort((x, y) => x.length - y.length);
    const [choice] = fitting;
    // "Istanbul, TUR" and "Istanbul, Fatih, TUR" are both right, so take the shorter one.
    if (choice === undefined || (!search && fitting.length > 1)) continue;
    await options.nth(texts.indexOf(choice)).click();
    return choice;
  }
  if (answer.searches) await input.fill("");
  await input.press("Escape");
  return undefined;
}

/** Fills one field and returns what it now shows, or undefined when it is left to the user. */
async function fillField(page: Page, field: Field, facts: Facts, documents?: Documents) {
  const all = page.locator(`[data-goblin="${field.id}"]`);
  const label = cleanLabel(field.label);
  const isLetter = /\bcover letter\b/i.test(label);
  if (field.kind === "file") {
    const path = isLetter
      ? documents?.letter
      : /\b(resume|cv)\b/i.test(label)
        ? documents?.cv
        : undefined;
    if (!path) return undefined;
    await all.setInputFiles(path);
    return path.split(/[\\/]/).at(-1);
  }
  if (field.kind === "text" && isLetter) {
    if (!documents) return undefined;
    await all.fill(documents.letterText);
    return "text of the cover letter";
  }
  const answer = answerFor(label, facts);
  if (!answer?.text) return undefined;

  if (field.kind === "combobox") return fillCombobox(page, all, answer);
  if (field.kind === "text") {
    const type = await all.getAttribute("type");
    if (type === "date") return undefined;
    const value = type === "number" ? answer.text.replace(/[£,]/g, "") : answer.text;
    if (type === "number" && !/^\d+$/.test(value)) return undefined;
    await all.fill(value);
    return value;
  }
  const index = only(field.options, answer);
  if (index === undefined) return undefined;
  if (field.kind === "select") await all.selectOption({ index });
  // A hidden checkbox belongs to the buttons and may come before or after them.
  else if (field.kind === "buttons") {
    await page.locator(`button[data-goblin="${field.id}"]`).nth(index).click();
  } else await all.nth(index).check({ force: true });
  return field.options[index];
}

/** Stops the page from sending the form while it is being filled. */
export async function guardSubmit(page: Page) {
  await page.addInitScript(() => {
    const state = window as unknown as { goblinDone?: boolean };
    window.addEventListener(
      "submit",
      (event) => {
        if (state.goblinDone) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true,
    );
  });
}

/** Fills what is certain, marks the rest and never touches the submit button. */
export async function fillForm(page: Page, facts: Facts, documents?: Documents): Promise<Result> {
  await page.waitForSelector("input[type=file]", { state: "attached", timeout: 30_000 });
  await page.waitForTimeout(1500);
  const result: Result = { filled: [], open: [] };
  // An answer can make new questions appear.
  for (let round = 0; round < 3; round++) {
    const fields = await page.evaluate(describeFields);
    if (fields.length === 0) break;
    // Lever reads the CV and fills in fields by itself, so upload first and correct it after.
    fields.sort((a, b) => Number(b.kind === "file") - Number(a.kind === "file"));
    let uploading = false;
    for (const field of fields) {
      if (uploading && field.kind !== "file") {
        await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(1500);
        uploading = false;
      }
      const label = cleanLabel(field.label) || "(no label)";
      const value = await fillField(page, field, facts, documents).catch(() => undefined);
      if (value !== undefined) {
        result.filled.push({ label, value });
        uploading ||= field.kind === "file";
        continue;
      }
      result.open.push({ label, required: field.required });
      if (field.required) {
        await page
          .locator(`[data-goblin="${field.id}"]`)
          .first()
          .evaluate((e) => {
            const box = e.closest<HTMLElement>(
              "[data-field-path], .application-question, .file-upload, fieldset, .field-wrapper",
            );
            (box ?? (e as HTMLElement)).style.outline = "2px solid #e8590c";
          })
          .catch(() => {});
      }
    }
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => {
    (window as unknown as { goblinDone?: boolean }).goblinDone = true;
  });
  return result;
}
