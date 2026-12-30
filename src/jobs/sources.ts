import { z } from "zod";
import type { Job, Salary, Source } from "./job.ts";
import { decodeEntities, htmlToText } from "./text.ts";

export interface Request {
  url: string;
  headers?: Record<string, string>;
}

const nullish = <T extends z.ZodType>(type: T) => type.nullish().transform((v) => v ?? undefined);
const isoDate = (value: string | number | undefined) => {
  const date = new Date(value ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};
const unique = (items: (string | undefined)[]) => [
  ...new Set(items.flatMap((i) => (i?.trim() ? [i.trim()] : []))),
];

const greenhouse = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      title: z.string(),
      company_name: nullish(z.string()),
      location: nullish(z.object({ name: nullish(z.string()) })),
      offices: nullish(
        z.array(z.object({ name: nullish(z.string()), location: nullish(z.string()) })),
      ),
      content: nullish(z.string()),
      absolute_url: z.url(),
      first_published: nullish(z.string()),
    }),
  ),
});

const lever = z.array(
  z.object({
    id: z.string(),
    text: z.string(),
    country: nullish(z.string()),
    categories: z.object({
      location: nullish(z.string()),
      allLocations: nullish(z.array(z.string())),
    }),
    descriptionPlain: nullish(z.string()),
    additionalPlain: nullish(z.string()),
    lists: nullish(z.array(z.object({ text: z.string(), content: z.string() }))),
    hostedUrl: z.url(),
    createdAt: nullish(z.number()),
    salaryRange: nullish(
      z.object({
        min: nullish(z.number()),
        max: nullish(z.number()),
        currency: nullish(z.string()),
        interval: nullish(z.string()),
      }),
    ),
  }),
);

const ashby = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      location: nullish(z.string()),
      secondaryLocations: nullish(z.array(z.object({ location: nullish(z.string()) }))),
      address: nullish(
        z.object({
          postalAddress: nullish(z.object({ addressCountry: nullish(z.string()) })),
        }),
      ),
      descriptionPlain: nullish(z.string()),
      jobUrl: z.url(),
      publishedAt: nullish(z.string()),
      compensation: nullish(
        z.object({
          summaryComponents: nullish(
            z.array(
              z.object({
                compensationType: nullish(z.string()),
                interval: nullish(z.string()),
                currencyCode: nullish(z.string()),
                minValue: nullish(z.number()),
                maxValue: nullish(z.number()),
              }),
            ),
          ),
        }),
      ),
    }),
  ),
});

const reed = z.object({
  totalResults: z.number(),
  results: z.array(
    z.object({
      jobId: z.number(),
      jobTitle: z.string(),
      employerName: nullish(z.string()),
      locationName: nullish(z.string()),
      minimumSalary: nullish(z.number()),
      maximumSalary: nullish(z.number()),
      currency: nullish(z.string()),
      date: nullish(z.string()),
      jobDescription: nullish(z.string()),
      jobUrl: z.url(),
    }),
  ),
});

/** "London" + "GB" -> "London, GB", but "London, UK" already names its country. */
const withCountry = (place = "", country = "") =>
  /\b(united kingdom|uk|gb)\b/i.test(place) ? place : [place, country].filter(Boolean).join(", ");

function salary(min?: number, max?: number, currency = "GBP", predicted = false) {
  if (currency !== "GBP" || (!min && !max)) return undefined;
  // Reed gives no period: £500 is a day rate and £65 an hourly one.
  const top = max || min || 0;
  const period = top < 200 ? "hour" : top < 3000 ? "day" : "year";
  return {
    min: min || undefined,
    max: max || undefined,
    period,
    ...(predicted && { predicted }),
  } satisfies Salary;
}

const adzuna = z.object({
  count: z.number(),
  results: z.array(
    z.object({
      id: z.coerce.string(),
      title: z.string(),
      company: nullish(z.object({ display_name: nullish(z.string()) })),
      location: nullish(z.object({ display_name: nullish(z.string()) })),
      description: nullish(z.string()),
      redirect_url: z.url(),
      created: nullish(z.string()),
      contract_type: nullish(z.string()),
      salary_min: nullish(z.number()),
      salary_max: nullish(z.number()),
      salary_is_predicted: nullish(z.coerce.string()),
    }),
  ),
});

const reedDetail = z.object({
  jobDescription: z.string(),
  yearlyMinimumSalary: nullish(z.number()),
  yearlyMaximumSalary: nullish(z.number()),
  currency: nullish(z.string()),
  salaryType: nullish(z.string()),
  contractType: nullish(z.string()),
});

export const reedDetailRequest = (key: string, id: string): Request => ({
  url: `https://www.reed.co.uk/api/1.0/jobs/${encodeURIComponent(id)}`,
  headers: reedHeaders(key),
});

const reedHeaders = (key: string) => ({
  Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}`,
});

/** Adds the full advert, which the search leaves out. */
export function withReedDetail(job: Job, body: unknown): Job {
  const detail = reedDetail.parse(body);
  const yearly = detail.salaryType === "per annum";
  return {
    ...job,
    description: htmlToText(detail.jobDescription),
    descriptionComplete: true,
    contract: detail.contractType ? detail.contractType !== "Permanent" : undefined,
    salary: yearly
      ? salary(detail.yearlyMinimumSalary, detail.yearlyMaximumSalary, detail.currency)
      : job.salary,
  };
}

/**
 * Adzuna turns day rates into yearly pay by multiplying by 260 working days, so £400-£450 a
 * day shows as £104,000-£117,000. Real salaries are round thousands that do not fit this.
 */
export function dayRateBehind(min?: number, max?: number) {
  if (!min || !max || min === max) return undefined;
  const rates = [min / 260, max / 260];
  const isRate = rates.every((r) => r >= 150 && r % 25 === 0);
  const isRoundSalary = min % 5000 === 0 && max % 5000 === 0;
  return isRate && !isRoundSalary ? { min: min / 260, max: max / 260 } : undefined;
}

/** Turns one API response into jobs. Throws when the response has an unexpected shape. */
export const parsers: Record<Source, (body: unknown, board: string) => Job[]> = {
  greenhouse: (body, board) =>
    greenhouse.parse(body).jobs.map((j) => ({
      source: "greenhouse",
      board,
      externalId: String(j.id),
      title: j.title.trim(),
      company: j.company_name?.trim() || board,
      locations: unique([
        j.location?.name,
        ...(j.offices ?? []).flatMap((o) => [o.location ?? o.name]),
      ]),
      // The API returns HTML that is itself entity-encoded.
      description: htmlToText(decodeEntities(j.content ?? "")),
      descriptionComplete: true,
      url: j.absolute_url,
      postedAt: isoDate(j.first_published),
    })),

  lever: (body, board) =>
    lever.parse(body).map((j) => ({
      source: "lever",
      board,
      externalId: j.id,
      title: j.text.trim(),
      company: board,
      locations: unique([
        // "country" belongs to the main location: "London" + GB, but also "Remote" + GB.
        withCountry(j.categories.location, j.country),
        ...(j.categories.allLocations ?? []).filter((l) => l !== j.categories.location),
      ]),
      description: [
        j.descriptionPlain,
        ...(j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`),
        j.additionalPlain,
      ]
        .filter(Boolean)
        .join("\n\n"),
      descriptionComplete: true,
      url: j.hostedUrl,
      postedAt: isoDate(j.createdAt),
      salary:
        j.salaryRange?.interval === "per-year-salary"
          ? salary(j.salaryRange.min, j.salaryRange.max, j.salaryRange.currency)
          : undefined,
    })),

  ashby: (body, board) =>
    ashby.parse(body).jobs.map((j) => {
      const pay = j.compensation?.summaryComponents?.find(
        (c) => c.compensationType === "Salary" && c.interval === "1 YEAR",
      );
      return {
        source: "ashby",
        board,
        externalId: j.id,
        title: j.title.trim(),
        company: board,
        locations: unique([
          withCountry(j.location, j.address?.postalAddress?.addressCountry),
          ...(j.secondaryLocations ?? []).map((s) => s.location),
        ]),
        description: j.descriptionPlain ?? "",
        descriptionComplete: true,
        url: j.jobUrl,
        postedAt: isoDate(j.publishedAt),
        salary: salary(pay?.minValue, pay?.maxValue, pay?.currencyCode ?? "unknown"),
      };
    }),

  reed: (body, board) =>
    reed.parse(body).results.map((j) => {
      const [day, month, year] = (j.date ?? "").split("/");
      return {
        source: "reed",
        board,
        externalId: String(j.jobId),
        title: j.jobTitle.trim(),
        company: j.employerName ?? "Unknown",
        locations: unique([withCountry(j.locationName, "UK")]),
        description: htmlToText(j.jobDescription ?? ""),
        descriptionComplete: false,
        url: j.jobUrl,
        postedAt: isoDate(`${year}-${month}-${day}`),
        salary: salary(j.minimumSalary, j.maximumSalary, j.currency),
      };
    }),

  adzuna: (body, board) =>
    adzuna.parse(body).results.map((j) => {
      const rate = dayRateBehind(j.salary_min, j.salary_max);
      return {
        source: "adzuna",
        board,
        externalId: j.id,
        title: htmlToText(j.title),
        company: j.company?.display_name ?? "Unknown",
        locations: unique([withCountry(j.location?.display_name, "UK")]),
        description: htmlToText(j.description ?? ""),
        descriptionComplete: false,
        url: j.redirect_url,
        postedAt: isoDate(j.created),
        contract: rate ? true : j.contract_type ? j.contract_type === "contract" : undefined,
        salary: rate
          ? { ...rate, period: "day" }
          : salary(j.salary_min, j.salary_max, "GBP", j.salary_is_predicted === "1"),
      };
    }),
};

export const boardRequest: Record<"greenhouse" | "lever" | "ashby", (board: string) => Request> = {
  greenhouse: (b) => ({
    url: `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b)}/jobs?content=true`,
  }),
  lever: (b) => ({ url: `https://api.lever.co/v0/postings/${encodeURIComponent(b)}?mode=json` }),
  ashby: (b) => ({
    url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(b)}?includeCompensation=true`,
  }),
};

export const REED_PAGE = 100;
export function reedRequest(key: string, keywords: string, location: string, skip = 0): Request {
  const query = new URLSearchParams({
    keywords,
    ...(location && { locationName: location, distanceFromLocation: "20" }),
    resultsToTake: String(REED_PAGE),
    resultsToSkip: String(skip),
  });
  return {
    url: `https://www.reed.co.uk/api/1.0/search?${query}`,
    headers: reedHeaders(key),
  };
}

export function adzunaRequest(id: string, key: string, what: string, where: string): Request {
  const query = new URLSearchParams({
    app_id: id,
    app_key: key,
    what,
    ...(where && { where, distance: "30" }),
    results_per_page: "50",
    max_days_old: "30",
  });
  return { url: `https://api.adzuna.com/v1/api/jobs/gb/search/1?${query}` };
}
