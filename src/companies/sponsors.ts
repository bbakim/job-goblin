import { compareNames, coreName } from "./names.ts";

const PAGE = "https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers";

export interface Sponsor {
  name: string;
  town: string;
  /** Only an A rating lets an employer sponsor new workers. */
  aRated: boolean;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/** Keeps the employers that may sponsor a Skilled Worker visa. */
export function parseSponsors(csv: string): Sponsor[] {
  const [header, ...rows] = parseCsv(csv.replace(/^\uFEFF/, ""));
  const column = (name: string) => {
    const index = header?.indexOf(name) ?? -1;
    if (index < 0) throw new Error(`The sponsor register has no "${name}" column any more.`);
    return index;
  };
  const [name, town, rating, route] = [
    column("Organisation Name"),
    column("Town/City"),
    column("Type & Rating"),
    column("Route"),
  ];
  const sponsors = new Map<string, Sponsor>();
  for (const row of rows) {
    if (row[route]?.trim() !== "Skilled Worker") continue;
    const sponsor = {
      name: (row[name] ?? "").trim(),
      town: (row[town] ?? "").trim(),
      aRated: /\bA rating\b|\bA \(/i.test(row[rating] ?? ""),
    };
    const key = sponsor.name.toLowerCase();
    if (sponsor.name && !sponsors.get(key)?.aRated) sponsors.set(key, sponsor);
  }
  return [...sponsors.values()];
}

export async function downloadSponsors(): Promise<Sponsor[]> {
  const options = () => ({ signal: AbortSignal.timeout(60_000) });
  const page = await fetch(PAGE, options());
  const url = (await page.text()).match(
    /https:\/\/assets\.publishing\.service\.gov\.uk\/[^"\s]+\.csv/,
  )?.[0];
  if (!page.ok || !url) throw new Error("The sponsor register was not found on gov.uk.");
  const file = await fetch(url, options());
  if (!file.ok) throw new Error(`Sponsor register: HTTP ${file.status}`);
  const sponsors = parseSponsors(await file.text());
  // Guards against a cut-off download, which would turn real sponsors into "not found".
  if (sponsors.length < 10_000) throw new Error("The sponsor register looks incomplete.");
  return sponsors;
}

export interface SponsorMatch {
  fit: "same" | "similar" | "unclear" | "none";
  /** One entry unless the fit is unclear. */
  found: Sponsor[];
}

export class SponsorIndex {
  #byWord = new Map<string, { name: string; sponsor: Sponsor }[]>();

  constructor(sponsors: Sponsor[]) {
    for (const sponsor of sponsors) {
      // "Roofoods Ltd t/a Deliveroo" can be found under both names.
      for (const name of sponsor.name.split(/\s+(?:t\/a|trading as)\s+/i)) {
        const compact = coreName(name).replaceAll(" ", "").slice(0, 4);
        const list = this.#byWord.get(compact) ?? [];
        list.push({ name, sponsor });
        this.#byWord.set(compact, list);
      }
    }
  }

  find(employer: string): SponsorMatch {
    const near = this.#byWord.get(coreName(employer).replaceAll(" ", "").slice(0, 4)) ?? [];
    for (const fit of ["same", "similar"] as const) {
      const hits = near.filter((n) => compareNames(employer, n.name) === fit);
      const found = [...new Map(hits.map((h) => [coreName(h.sponsor.name), h.sponsor])).values()];
      if (found.length === 1) return { fit, found };
      if (found.length > 1) return { fit: "unclear", found };
    }
    return { fit: "none", found: [] };
  }
}
