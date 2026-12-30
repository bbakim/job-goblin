import type { StoredJob } from "../jobs/store.ts";
import type { CompaniesHouse, CompanyRecord } from "./companiesHouse.ts";
import { coreName, looksLikeAgency } from "./names.ts";
import type { SponsorIndex } from "./sponsors.ts";

export interface Company {
  key: string;
  name: string;
  /**
   * confirmed: named in companies.yaml. likely: a licensed sponsor has the same name.
   * unclear: only a namesake or several companies were found, see candidates.
   */
  match: "confirmed" | "likely" | "unclear" | "none" | "agency";
  /** "not-found" is not proof: the licence can be under another company name. */
  sponsor: "yes" | "not-a-rated" | "not-found" | "unclear";
  sponsorName?: string | undefined;
  /** Possible registered names when the match is unclear. */
  candidates: string[];
  record?: CompanyRecord | undefined;
  /** What companies.yaml said at the time. A change there makes the row outdated. */
  basis?: string | undefined;
}

/** Board names are stable, job sites only give a company name. */
export const companyKey = (job: Pick<StoredJob, "board" | "company">) =>
  job.board === "search" ? coreName(job.company) : job.board;

export interface KnownEmployers {
  legalNames: Record<string, string>;
  agencies: string[];
}

export const basisOf = (key: string, { legalNames, agencies }: KnownEmployers) =>
  agencies.includes(key)
    ? "agency"
    : Object.hasOwn(legalNames, key)
      ? `name: ${legalNames[key]}`
      : "";

export async function lookUp(
  key: string,
  jobs: Pick<StoredJob, "company" | "description" | "board">[],
  { legalNames, agencies }: KnownEmployers,
  sponsors: SponsorIndex,
  house: Pick<CompaniesHouse, "findByName" | "read">,
): Promise<Company> {
  const name = jobs[0]?.company.trim() || key;
  const confirmed = Object.hasOwn(legalNames, key) ? legalNames[key] : undefined;
  const base = { key, name, candidates: [] as string[] };
  const fromSite = jobs.every((j) => j.board === "search");
  const adverts = jobs.map((j) => j.description);
  if (agencies.includes(key) || (!confirmed && fromSite && looksLikeAgency(name, adverts))) {
    return { ...base, match: "agency", sponsor: "unclear" };
  }

  const licence = sponsors.find(confirmed ?? name);
  const [found] = licence.found;
  if (licence.fit === "unclear") {
    const candidates = licence.found.slice(0, 5).map((s) => s.name);
    return { ...base, match: "unclear", sponsor: "unclear", candidates };
  }
  const sponsor = found ? (found.aRated ? "yes" : "not-a-rated") : "not-found";
  const registered = found?.name.split(/\s+(?:t\/a|trading as)\s+/i)[0];
  const licensed = { ...base, sponsor, sponsorName: found?.name } as const;

  const hits = await house.findByName(confirmed ?? registered ?? name);
  const [hit] = hits;
  const trusted = confirmed ? "confirmed" : found ? "likely" : undefined;
  // Overseas companies can hold a licence without being found at Companies House.
  if (!hit) return { ...licensed, match: trusted ?? "none" };
  const unclear = {
    ...licensed,
    match: "unclear",
    candidates: hits.slice(0, 5).map((h) => `${h.title} ${h.number}`),
  } as const;
  if (hits.length > 1) return unclear;
  const record = await house.read(hit.number);
  // SIC division 78 is employment agencies.
  if (!confirmed && fromSite && record?.sic.some((code) => code.startsWith("78"))) {
    return { ...base, match: "agency", sponsor: "unclear" };
  }
  // Many unrelated firms share a short name, so a namesake alone proves nothing.
  if (!trusted) return unclear;
  // "Prima" the insurer is not Prima the food wholesaler, even if that one has a licence.
  const small = ["micro", "small"].includes(sizeOf(record));
  if (!confirmed && record && small && !record.sic.some((code) => /^(58|6[1-6]|72)/.test(code))) {
    return { ...unclear, sponsor: "unclear", sponsorName: undefined };
  }
  return { ...licensed, match: trusted, record };
}

export type Size = "micro" | "small" | "medium" | "large" | "medium or large" | "unknown";

export function sizeOf(record: CompanyRecord | undefined): Size {
  const count = record?.employees?.count;
  // Zero is common in filings of holding companies and new firms, so it says nothing.
  if (count) return count < 10 ? "micro" : count < 50 ? "small" : count < 250 ? "medium" : "large";
  const type = record?.accountsType ?? "";
  if (type === "micro-entity") return "micro";
  if (/^(small|total-exemption|unaudited-abridged|audited-abridged)/.test(type)) return "small";
  if (type === "medium") return "medium";
  if (type === "full" || type === "group") return "medium or large";
  return "unknown";
}

const SECTORS: Record<string, string> = {
  "26": "electronics",
  "30": "transport equipment",
  "35": "energy supply",
  "46": "wholesale",
  "47": "retail",
  "49": "land transport",
  "53": "post and couriers",
  "56": "food service",
  "58": "publishing and software products",
  "59": "film, TV and music",
  "61": "telecoms",
  "62": "software and IT services",
  "63": "data and web services",
  "64": "financial services",
  "65": "insurance",
  "66": "finance support",
  "68": "property",
  "69": "legal and accounting",
  "70": "head office and consulting",
  "71": "engineering",
  "72": "research",
  "73": "advertising",
  "74": "professional services",
  "78": "recruitment",
  "79": "travel",
  "82": "business support",
  "84": "public administration",
  "85": "education",
  "86": "health",
  "96": "personal services",
};
export const sectorsOf = (record: CompanyRecord | undefined) => [
  ...new Set((record?.sic ?? []).map((code) => SECTORS[code.slice(0, 2)] ?? `SIC ${code}`)),
];
