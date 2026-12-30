import { type Company, sizeOf } from "../companies/company.ts";
import { matchSkills } from "../cv/tailor.ts";
import { isUkLocation, levelOf } from "../jobs/classify.ts";
import type { Job } from "../jobs/job.ts";
import type { Profile } from "../profile.ts";
import { sponsorshipMinimum } from "../visa.ts";
import { isRemote, regionOf } from "./region.ts";
import { needsClearance, requiredYears, sponsorshipIn, weeklyHours } from "./requirements.ts";
import type { Estimate, SalaryModel } from "./salary.ts";

/** now: with sponsorship. later: with a partner's visa. */
export type VisaRoute = "now" | "later" | "unsuitable";

export interface Score {
  total: number;
  route: VisaRoute;
  /** Yearly salary to ask for. */
  ask?: number | undefined;
  estimate?: Estimate | undefined;
  reasons: string[];
}

/** Technologies that adverts often name. The ones in the profile are skipped. */
const TECHNOLOGIES: [string, RegExp, number][] = [
  ["C#/.NET", /\bC#|\.NET\b/i, 2],
  ["PHP", /\bPHP\b|\bLaravel\b/i, 2],
  ["Ruby", /\bRuby\b/i, 2],
  ["C++", /\bC\+\+/i, 2],
  ["Scala", /\bScala\b/, 2],
  ["Kotlin", /\bKotlin\b/i, 1],
  ["Rust", /\bRust\b/, 2],
  ["Elixir", /\bElixir\b/i, 2],
  ["Python", /\bPython\b/i, 2],
  ["Java", /\bJava\b/i, 2],
  ["Go", /\bGolang\b/i, 2],
  ["TypeScript", /\bTypeScript\b/i, 2],
  ["React", /\bReact(\.?js)?\b/, 2],
  ["Node.js", /\bNode(\.?js)?\b/i, 1],
  ["Angular", /\bAngular\b/i, 1],
  ["Vue", /\bVue(\.?js)?\b/i, 1],
  ["AWS", /\bAWS\b/, 1],
  ["Azure", /\bAzure\b/i, 1],
  ["Google Cloud", /\bGCP\b|\bGoogle Cloud\b/i, 1],
  ["Kubernetes", /\bKubernetes\b|\bK8s\b/i, 1],
  ["Terraform", /\bTerraform\b/i, 1],
  ["GraphQL", /\bGraphQL\b/i, 1],
  ["MongoDB", /\bMongoDB\b/i, 1],
];

const pounds = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const clamp = (n: number, low: number, high: number) => Math.min(Math.max(n, low), high);

function skillPoints(profile: Profile, job: Job) {
  const text = `${job.title}\n${job.description}`;
  const tags = matchSkills(profile, text);
  const labels = Object.values(profile.skills).flatMap((s) => [s.label, ...s.aliases]);
  const unknown = TECHNOLOGIES.filter(([, pattern]) => !labels.some((l) => pattern.test(l)));
  const missing = unknown.filter(([, pattern]) => pattern.test(text));
  const core = profile.preferences.core_skills.filter((t) => tags.has(t));

  const have = [...tags].reduce((sum, t) => sum + (core.includes(t) ? 2 : 1), 0);
  const lack = missing.reduce((sum, [, , weight]) => sum + weight, 0);
  // Little is known about an advert that names one technology, so stay near the middle.
  let points = ((have + 1.5) / (have + lack + 4)) * 32 + Math.min(core.length, 3) * (8 / 3);
  const titleTags = matchSkills(profile, job.title);
  const titleMissing = missing.filter(([, pattern]) => pattern.test(job.title));
  if (titleMissing.length > 0 && titleTags.size === 0) points *= 0.4;

  const name = (tag: string) => profile.skills[tag]?.label ?? tag;
  const known = [...core, ...[...tags].filter((t) => !core.includes(t))].slice(0, 6).map(name);
  const reasons = [
    `skills: ${known.join(", ") || "none named"}` +
      (missing.length > 0
        ? `; not in profile: ${missing
            .slice(0, 5)
            .map(([n]) => n)
            .join(", ")}`
        : ""),
  ];
  return { points: Math.min(points, 40), reasons };
}

function experiencePoints(profile: Profile, job: Job) {
  const have = profile.preferences.years_of_experience;
  const level = levelOf(job.title);
  const years = requiredYears(job.description);
  const cap = level === "senior" ? 6 : level === "junior" ? 12 : 25;
  if (years === undefined) {
    const points = level === "senior" ? 4 : level === "junior" ? 12 : 18;
    return { points, reasons: [`experience: years not stated, ${level} title`] };
  }
  const gap = years - have;
  const points = gap <= 0 ? 25 : gap <= 1 ? 21 : gap <= 2 ? 13 : gap <= 3 ? 6 : 1;
  return {
    points: Math.min(points, cap),
    reasons: [`experience: asks ${years}+ years, ${level} title`],
  };
}

function placePoints(profile: Profile, job: Job) {
  const places = job.locations.filter(isUkLocation);
  const region = regionOf(places);
  if (isRemote(places, job.description)) return { points: 15, region, reasons: ["place: remote"] };
  const wanted = (profile.preferences.regions as string[]).includes(region);
  const points = wanted ? 15 : region === "UK, no town" ? 10 : 3;
  return { points, region, reasons: [`place: ${region}`] };
}

function visaRoute(job: Job, company: Company | undefined, contract: boolean, minimum: number) {
  if (needsClearance(job.description)) {
    return { route: "unsuitable" as const, points: 0, reason: "asks for UK security clearance" };
  }
  const says = sponsorshipIn(job.description);
  const top = job.salary?.period === "year" ? (job.salary.max ?? job.salary.min) : undefined;
  const later = (reason: string) => ({ route: "later" as const, points: 3, reason });
  if (says === "refused") return later("advert refuses sponsorship");
  if (contract) return later("contract work cannot be sponsored here");
  if (top && top < minimum) return later(`pays less than the ${pounds(minimum)} visa minimum`);
  if (company?.sponsor === "not-a-rated") return later("licence is not A-rated");
  if (says === "offered")
    return { route: "now" as const, points: 10, reason: "advert offers sponsorship" };
  if (company?.sponsor === "yes") {
    return { route: "now" as const, points: 8, reason: "employer has a sponsor licence" };
  }
  if (company?.match === "agency") return later("agency, employer unknown");
  if (company?.sponsor === "unclear") return later("sponsor licence unclear, check the company");
  return later("no sponsor licence found");
}

export function scoreJob(
  advert: Job,
  company: Company | undefined,
  profile: Profile,
  model: SalaryModel,
): Score {
  // A figure guessed by the job site is not a promise by the employer.
  const job = advert.salary?.predicted ? { ...advert, salary: undefined } : advert;
  const { salary: wish } = profile.preferences;
  const contract = job.contract ?? (job.salary !== undefined && job.salary.period !== "year");
  const hours = weeklyHours(job.description);
  const visaMinimum = sponsorshipMinimum(hours);
  const minimum = Math.max(wish.min, visaMinimum);

  const skills = skillPoints(profile, job);
  const experience = experiencePoints(profile, job);
  const place = placePoints(profile, job);
  const visa = visaRoute(job, company, contract, visaMinimum);

  const stated = job.salary?.period === "year" ? job.salary : undefined;
  const estimate = stated
    ? undefined
    : model.estimate(place.region, levelOf(job.title), sizeOf(company?.record));
  let pay = 5;
  let ask: number | undefined;
  let payReason = "salary: unknown";
  if (contract) {
    payReason = "salary: contract rate";
  } else if (stated) {
    const low = stated.min ?? stated.max ?? 0;
    const high = stated.max ?? low;
    pay = high >= minimum ? 10 : 0;
    // The lower part of a published range suits a few years of experience; the top is for
    // seniors. Never below the own minimum.
    ask = Math.max(minimum, low + (high - low) / 4);
    payReason = `salary: ${pounds(low)}${high > low ? `-${pounds(high)}` : ""}`;
    if (high < minimum) payReason += `, below your ${pounds(minimum)}`;
  } else if (estimate) {
    pay = estimate.likely >= minimum ? 8 : estimate.high >= minimum ? 5 : 2;
    // A senior advert pays more, but the applicant asks for what mid level work pays.
    const senior = levelOf(job.title) === "senior";
    const own =
      (senior && model.estimate(place.region, "mid", sizeOf(company?.record))) || estimate;
    // London is expensive: ask for the upper end, or more where even the cheaper quarter
    // of the adverts pays more than that.
    const top = Math.max(minimum, wish.max, place.region === "London area" ? own.low : 0);
    ask = place.region === "London area" ? top : clamp(own.likely, minimum, top);
    payReason = `salary: not stated, estimate ${pounds(estimate.low)}-${pounds(estimate.high)} (${estimate.adverts} adverts, ${estimate.basis})`;
  }
  if (hours && hours !== 37.5) payReason += `; ${hours} hours a week`;

  let total = skills.points + experience.points + place.points + pay + visa.points;
  if (visa.route === "unsuitable") total = Math.min(total, 20);
  return {
    total: Math.round(total),
    route: visa.route,
    ask: ask && Math.ceil(ask / 500) * 500,
    estimate,
    reasons: [
      ...skills.reasons,
      ...experience.reasons,
      ...place.reasons,
      payReason,
      `visa: ${visa.reason}`,
    ],
  };
}
