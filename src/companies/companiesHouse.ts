import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { compareNames, coreName } from "./names.ts";

const API = "https://api.company-information.service.gov.uk";

const search = z.object({
  items: z
    .array(
      z.object({
        title: z.string(),
        company_number: z.string(),
        company_status: z.string().optional(),
      }),
    )
    .default([]),
});
const profile = z.object({
  company_name: z.string(),
  date_of_creation: z.string().optional(),
  sic_codes: z.array(z.string()).default([]),
  accounts: z
    .object({ last_accounts: z.object({ type: z.string().optional() }).nullish() })
    .optional(),
});
const owners = z.object({
  items: z
    .array(
      z.object({
        name: z.string().optional(),
        ceased: z.boolean().optional(),
        ceased_on: z.string().optional(),
        natures_of_control: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});
const officers = z.object({
  items: z
    .array(
      z.object({ name: z.string(), officer_role: z.string(), resigned_on: z.string().optional() }),
    )
    .default([]),
});
const filings = z.object({
  items: z
    .array(
      z.object({
        action_date: z.string().optional(),
        links: z.object({ document_metadata: z.url().optional() }).optional(),
      }),
    )
    .default([]),
});
const document = z.object({ resources: z.record(z.string(), z.unknown()).default({}) });

export interface CompanyRecord {
  number: string;
  legalName: string;
  founded?: string | undefined;
  sic: string[];
  accountsType?: string | undefined;
  owners: string[];
  directors: string[];
  employees?: { count: number; date: string } | undefined;
}

/** "ownership-of-shares-75-to-100-percent" -> "75-100%" */
export function shareOf(natures: string[]): string | undefined {
  const range = natures
    .map((n) => n.match(/^ownership-of-shares-(?:more-than-)?(\d+)-to-(\d+)-percent/))
    .find(Boolean);
  return range ? `${range[1]}-${range[2]}%` : undefined;
}

/** Reads the newest figure from accounts filed as iXBRL. It comes first in the document. */
export function readEmployees(xhtml: string): number | undefined {
  const tag = xhtml.match(
    /<ix:nonFraction\b[^>]*\bname="[^":]*:AverageNumberEmployeesDuringPeriod"[^>]*>([\s\S]*?)<\/ix:nonFraction>/i,
  );
  const digits = tag?.[1]?.replace(/<[^>]+>|[\s,]/g, "");
  return digits && /^\d+$/.test(digits) ? Number(digits) : undefined;
}

export class CompaniesHouse {
  #headers: Record<string, string>;
  #fetch: typeof fetch;
  #waitUntil = 0;
  #announced = false;

  constructor(key: string, fetcher: typeof fetch = fetch) {
    this.#headers = { Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` };
    this.#fetch = fetcher;
  }

  /** Undefined means 404. The service allows 600 requests in 5 minutes and says how many are left. */
  async #get(url: string, accept = "application/json"): Promise<Response | undefined> {
    for (let attempt = 1; ; attempt++) {
      const wait = this.#waitUntil - Date.now();
      if (wait > 0) {
        if (!this.#announced) {
          this.#announced = true;
          console.log(
            `Companies House allows 600 requests in 5 minutes, waiting ${Math.ceil(wait / 1000)} s.`,
          );
        }
        await sleep(wait);
        this.#announced = false;
      }
      const response = await this.#fetch(url, {
        headers: { ...this.#headers, Accept: accept },
        signal: AbortSignal.timeout(30_000),
      });
      const left = Number(response.headers.get("x-ratelimit-remain") ?? Number.NaN);
      const reset = Number(response.headers.get("x-ratelimit-reset") ?? Number.NaN);
      if ((left < 20 || response.status === 429) && reset > 0) {
        this.#waitUntil = Math.min(reset * 1000 + 1000, Date.now() + 301_000);
      }
      if (response.ok) return response;
      if (response.status === 404) return undefined;
      const temporary = response.status === 429 || response.status >= 500;
      if (!temporary || attempt === 3) throw new Error(`Companies House: HTTP ${response.status}`);
      await sleep(1000 * attempt);
    }
  }

  async #json<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T> | undefined> {
    const response = await this.#get(path.startsWith("https:") ? path : API + path);
    return response && schema.parse(await response.json());
  }

  /** Company numbers of active companies with this name. More than one means unclear. */
  async findByName(name: string): Promise<{ number: string; title: string }[]> {
    const query = new URLSearchParams({ q: name, items_per_page: "20" });
    const result = await this.#json(`/search/companies?${query}`, search);
    const same = (result?.items ?? [])
      .filter((i) => i.company_status === "active" && compareNames(name, i.title) === "same")
      .map((i) => ({ number: i.company_number, title: i.title }));
    const full = (s: string) => coreName(s.replace(/\buk\b/gi, "unitedkingdom"));
    const exact = same.filter((i) => full(i.title) === full(name));
    return exact.length > 0 ? exact : same;
  }

  async read(number: string): Promise<CompanyRecord | undefined> {
    const path = `/company/${encodeURIComponent(number)}`;
    const [info, control, people, accounts] = await Promise.all([
      this.#json(path, profile),
      this.#json(`${path}/persons-with-significant-control`, owners),
      this.#json(`${path}/officers?items_per_page=50`, officers),
      this.#json(`${path}/filing-history?category=accounts&items_per_page=1`, filings),
    ]);
    if (!info) return undefined;
    return {
      number,
      legalName: info.company_name,
      founded: info.date_of_creation,
      sic: info.sic_codes,
      accountsType: info.accounts?.last_accounts?.type,
      owners: (control?.items ?? []).flatMap((o) => {
        if (!o.name || o.ceased || o.ceased_on) return [];
        const share = shareOf(o.natures_of_control);
        return [share ? `${o.name} (${share})` : o.name];
      }),
      directors: (people?.items ?? [])
        .filter((p) => !p.resigned_on && /director/.test(p.officer_role))
        .map((p) => p.name),
      employees: await this.#employees(accounts?.items[0]),
    };
  }

  /** Large companies usually file scanned accounts, which cannot be read: then undefined. */
  async #employees(filing: z.infer<typeof filings>["items"][number] | undefined) {
    const url = filing?.links?.document_metadata;
    if (!url) return undefined;
    const type = "application/xhtml+xml";
    const meta = await this.#json(url, document);
    if (!meta || !(type in meta.resources)) return undefined;
    const count = readEmployees((await (await this.#get(`${url}/content`, type))?.text()) ?? "");
    return count === undefined ? undefined : { count, date: filing.action_date ?? "" };
  }
}
