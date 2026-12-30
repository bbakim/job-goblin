import { describe, expect, it } from "vitest";
import type { Company } from "../src/companies/company.ts";
import type { Job } from "../src/jobs/job.ts";
import { dayRateBehind, parsers, withReedDetail } from "../src/jobs/sources.ts";
import { JobStore } from "../src/jobs/store.ts";
import { loadProfile } from "../src/profile.ts";
import { isRemote, regionOf } from "../src/scoring/region.ts";
import {
  needsClearance,
  requiredYears,
  sponsorshipIn,
  weeklyHours,
} from "../src/scoring/requirements.ts";
import { type PaidJob, SalaryModel } from "../src/scoring/salary.ts";
import { scoreJob } from "../src/scoring/score.ts";
import { sponsorshipMinimum } from "../src/visa.ts";

const profile = loadProfile("profile.example.yaml"); // 3 years, Java, £55,000-65,000

it("raises the visa minimum with the weekly hours", () => {
  expect(sponsorshipMinimum()).toBe(54_700);
  expect(sponsorshipMinimum(40)).toBe(58_347);
  expect(sponsorshipMinimum(20)).toBe(41_700);
});

describe("regions", () => {
  it.each([
    ["Canary Wharf, UK", "London area"],
    ["EC2N4BQ, UK", "London area"],
    ["M53EE, UK", "Manchester area"],
    ["M26ET, UK", "Manchester area"],
    ["Saltley, UK", "Birmingham area"],
    ["ME14 1XX, UK", "other UK"],
    ["Bristol, UK", "other UK"],
    ["Remote, United Kingdom", "UK, no town"],
  ])("%s: %s", (place, region) => expect(regionOf([place])).toBe(region));
  it("tells remote jobs from remote systems", () => {
    expect(isRemote(["Remote, GB"], "")).toBe(true);
    expect(isRemote(["Leeds"], "This is a fully remote role")).toBe(true);
    expect(isRemote(["Leeds"], "You will debug remote servers")).toBe(false);
  });
});

describe("requirements", () => {
  it.each([
    ["5+ years of experience as an engineer", 5],
    ["3-5 years' experience in Java", 3],
    ["2-12+ years of industry software engineering experience", 2],
    ["at least five years developing applications", 5],
    ["2+ years of React experience. 4+ years of software experience", 4],
    [
      "For the last 12 years, we have built AI. 1-month sabbatical after 3 years of service",
      undefined,
    ],
    ["5+ years UK residency required", undefined],
    ["accounts for 16-17 year olds", undefined],
    ["25 years of experience as a company", undefined],
    ["5+ years experience building and running backend services", 5],
  ])("years: %s", (text, years) => expect(requiredYears(text)).toBe(years));

  it.each([
    ["Unfortunately, we are unable to provide visa sponsorship", "refused"],
    ["No sponsorship available", "refused"],
    ["Applicants must be able to work without sponsorship", "refused"],
    [
      "Visa sponsorship: We do sponsor visas! However, we aren't able to successfully sponsor visas for every role",
      "offered",
    ],
    ["Relocation support and visa sponsorship where applicable", "offered"],
    ["We can sponsor your visa", "offered"],
    ["You will mentor, sponsor and develop engineers", undefined],
    ["a co-sponsored sports card", undefined],
  ])("sponsorship: %s", (text, says) => expect(sponsorshipIn(text)).toBe(says));

  it("finds UK clearance, not US clearance", () => {
    expect(needsClearance("Active UK Security clearance, or eligibility")).toBe(true);
    expect(needsClearance("Must be SC cleared")).toBe(true);
    expect(needsClearance("Active US Security clearance")).toBe(false);
    expect(needsClearance("clearance sale")).toBe(false);
  });
  it("reads weekly hours", () => {
    expect(weeklyHours("40 hours per week")).toBe(40);
    expect(weeklyHours("a 37.5-hour week")).toBe(37.5);
    expect(weeklyHours("40 hours each year to use for training")).toBeUndefined();
  });
});

describe("salary model", () => {
  const paid = (n: number, over: Partial<PaidJob> = {}): PaidJob => ({
    key: `job${n}`,
    region: "London area",
    level: "mid",
    salary: { min: n * 1000, max: n * 1000, period: "year" },
    ...over,
  });
  const ten = Array.from({ length: 9 }, (_, i) => paid(50 + i * 5)); // 50k..90k

  it("gives the middle half and places employers by size", () => {
    const model = new SalaryModel(ten);
    expect(model.estimate("London area", "mid", "unknown")).toMatchObject({
      low: 60_000,
      high: 80_000,
      likely: 70_000,
      adverts: 9,
    });
    expect(model.estimate("London area", "mid", "small")?.likely).toBeLessThan(70_000);
    expect(model.estimate("London area", "mid", "large")?.likely).toBeGreaterThan(70_000);
  });
  it("ignores repeats, day rates and guessed figures, and says nothing on thin data", () => {
    const noise = [
      ...Array.from({ length: 20 }, () => paid(50)),
      ...Array.from({ length: 9 }, (_, i) =>
        paid(i, { salary: { min: 500, max: 500 + i, period: "day" } }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        paid(i + 60, { salary: { min: 60_000 + i, period: "year", predicted: true } }),
      ),
    ];
    expect(new SalaryModel(noise).estimate("London area", "mid", "unknown")).toBeUndefined();
  });
  it("does not mix London pay into other towns while there is enough data", () => {
    const north = Array.from({ length: 8 }, (_, i) => paid(40 + i, { region: "Manchester area" }));
    const estimate = new SalaryModel([...ten, ...north]).estimate(
      "Birmingham area",
      "mid",
      "unknown",
    );
    expect(estimate).toMatchObject({ basis: "mid, UK outside London", adverts: 8 });
  });
});

describe("scoreJob", () => {
  const sponsor = {
    key: "a",
    name: "A",
    match: "confirmed",
    sponsor: "yes",
    candidates: [],
  } as Company;
  const model = new SalaryModel([]);
  const job = (over: Partial<Job> = {}): Job => ({
    source: "lever",
    board: "a",
    externalId: "1",
    title: "Java Developer",
    company: "A",
    locations: ["London"],
    description: "Java, Spring Boot and PostgreSQL. 3+ years of experience.",
    descriptionComplete: true,
    url: "https://example.com",
    salary: { min: 55_000, max: 65_000, period: "year" },
    ...over,
  });
  const score = (over: Partial<Job> = {}, company: Company | undefined = sponsor) =>
    scoreJob(job(over), company, profile, model);

  it("rates a close match high and asks inside the published range", () => {
    expect(score().total).toBeGreaterThan(80);
    expect(score()).toMatchObject({ route: "now", ask: 57_500 });
  });
  it("keeps jobs that ask for more experience, with a lower score", () => {
    const more = score({
      description: "Java, Spring Boot and PostgreSQL. 7+ years of experience.",
    });
    expect(more.total).toBeLessThan(score().total - 15);
    expect(more.total).toBeGreaterThan(0);
  });
  it("ranks another main language lower", () => {
    const text = "C# and .NET. 3+ years of experience.";
    expect(score({ title: "C# Developer", description: text }).total).toBeLessThan(
      score().total - 25,
    );
  });
  it.each<[string, Partial<Job>, Company | undefined, string]>([
    [
      "below the visa minimum",
      { salary: { min: 45_000, max: 54_000, period: "year" } },
      sponsor,
      "later",
    ],
    [
      "enough for 37.5 but not for 40 hours",
      { salary: { max: 57_000, period: "year" }, description: "40 hours per week" },
      sponsor,
      "later",
    ],
    ["refused in the advert", { description: "We are unable to sponsor visas" }, sponsor, "later"],
    ["contract", { contract: true }, sponsor, "later"],
    ["no licence", {}, undefined, "later"],
    ["B rating", {}, { ...sponsor, sponsor: "not-a-rated" }, "later"],
    ["offered without a known licence", { description: "We can sponsor visas" }, undefined, "now"],
    ["clearance", { description: "Must hold SC clearance" }, sponsor, "unsuitable"],
  ])("visa route, %s", (_, over, company, route) => {
    expect(scoreJob(job(over), company, profile, model).route).toBe(route);
  });
  it("never asks for less than the visa minimum", () => {
    expect(score({ salary: { min: 40_000, max: 45_000, period: "year" } }).ask).toBe(55_000);
    expect(score({ description: "40 hours per week" }).ask).toBeGreaterThanOrEqual(58_347);
  });
  it("does not treat a guessed salary as the employer's offer", () => {
    const guess = score({ salary: { min: 40_000, max: 40_000, period: "year", predicted: true } });
    expect(guess.route).toBe("now");
    expect(guess.reasons).toContain("salary: unknown");
  });
});

describe("full Reed adverts", () => {
  const body = {
    totalResults: 1,
    results: [
      {
        jobId: 9,
        jobTitle: "Java Developer",
        employerName: "A",
        locationName: "Leeds",
        minimumSalary: 400,
        maximumSalary: 500,
        currency: "GBP",
        jobDescription: "short",
        jobUrl: "https://example.com/9",
      },
    ],
  };
  const [short] = parsers.reed(body, "search") as [Job];

  it("adds the text and the contract type but keeps a day rate a day rate", () => {
    const full = withReedDetail(short, {
      jobDescription: "<p>Long</p>",
      salaryType: "per day",
      contractType: "Contract",
      yearlyMinimumSalary: 104_000,
      currency: "GBP",
    });
    expect(full).toMatchObject({
      description: "Long",
      contract: true,
      salary: { min: 400, period: "day" },
    });
  });
  it("is not overwritten by the next search, and old search results expire", () => {
    const store = new JobStore(":memory:");
    const day = 86_400_000;
    const save = (at: number) =>
      store.save("reed", "search", [short], new Date(at * day).toISOString());
    save(100);
    const [saved] = store.incomplete("reed", 100 * day);
    if (saved) store.update({ ...saved, description: "Long", descriptionComplete: true });
    save(101);
    expect(store.open(101 * day)[0]?.description).toBe("Long");
    expect(store.incomplete("reed", 101 * day)).toEqual([]);
    expect(store.open(120 * day)).toEqual([]);
  });
});

it("finds the day rate behind a yearly Adzuna figure", () => {
  expect(dayRateBehind(104_000, 117_000)).toEqual({ min: 400, max: 450 });
  expect(dayRateBehind(60_000, 130_000)).toBeUndefined();
  expect(dayRateBehind(65_000, 130_000)).toBeUndefined();
  expect(dayRateBehind(50_000, 60_000)).toBeUndefined();
});

it("asks for more in London when the market pays more than the wish", () => {
  const paid = Array.from(
    { length: 9 },
    (_, i): PaidJob => ({
      key: `${i}`,
      region: "London area",
      level: "mid",
      salary: { min: 70_000 + i * 2000, period: "year" },
    }),
  );
  const london = {
    source: "lever",
    board: "a",
    externalId: "1",
    title: "Java Developer",
    company: "A",
    locations: ["London"],
    description: "Java",
    descriptionComplete: true,
    url: "https://example.com",
  } as const;
  expect(
    scoreJob({ ...london, locations: ["London"] }, undefined, profile, new SalaryModel(paid)).ask,
  ).toBe(74_000);
});

it("marks salaries that Adzuna guessed", () => {
  const body = {
    count: 1,
    results: [
      {
        id: 5,
        title: "<strong>Java</strong> Developer",
        redirect_url: "https://example.com/5",
        contract_type: "contract",
        salary_min: 51_234,
        salary_max: 51_234,
        salary_is_predicted: "1",
      },
    ],
  };
  expect(parsers.adzuna(body, "search")[0]).toMatchObject({
    title: "Java Developer",
    contract: true,
    salary: { predicted: true },
  });
});
