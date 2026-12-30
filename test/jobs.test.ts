import { describe, expect, it, vi } from "vitest";
import { isDeveloperRole, isUkLocation, levelOf } from "../src/jobs/classify.ts";
import { planTasks, runTasks } from "../src/jobs/fetch.ts";
import type { Job } from "../src/jobs/job.ts";
import { parsers } from "../src/jobs/sources.ts";
import { JobStore } from "../src/jobs/store.ts";
import { htmlToText } from "../src/jobs/text.ts";

const job = (over: Partial<Job> = {}): Job => ({
  source: "greenhouse",
  board: "acme",
  externalId: "1",
  title: "Software Engineer",
  company: "Acme",
  locations: ["London"],
  description: "",
  descriptionComplete: true,
  url: "https://example.com/1",
  ...over,
});

describe("classify", () => {
  it.each([
    "London",
    "Remote, UK",
    "Manchester, England",
    "Remote, GB",
    "York",
    "Cambridge, UK",
    "Cardiff, Wales",
  ])("UK: %s", (l) => expect(isUkLocation(l)).toBe(true));
  it.each([
    "London, Ontario",
    "Cambridge, MA",
    "Birmingham, Alabama",
    "New York",
    "Berlin",
    "Dublin, Ireland",
    "Kyiv, Ukraine",
    "Sydney, New South Wales, Australia",
  ])("not UK: %s", (l) => expect(isUkLocation(l)).toBe(false));
  it.each([
    "Software Engineer",
    "Backend Engineer - Payments",
    "Full-Stack Developer",
    "Java Developer",
    "Engineer II, Platform",
  ])("developer: %s", (t) => expect(isDeveloperRole(t)).toBe(true));
  it.each([
    "Software Engineering Manager",
    "Sales Engineer",
    "Android Engineer",
    "Product Manager",
    "QA Software Engineer",
  ])("not a target role: %s", (t) => expect(isDeveloperRole(t)).toBe(false));
  it("reads the level", () => {
    expect(
      ["Senior Java Developer", "Graduate Software Engineer", "Software Engineer II"].map(levelOf),
    ).toEqual(["senior", "junior", "mid"]);
  });
});

describe("parsers", () => {
  it("greenhouse: decodes the double-encoded advert", () => {
    const body = {
      jobs: [
        {
          id: 7,
          title: "Dev",
          company_name: "Acme",
          location: { name: "London" },
          offices: [],
          content:
            "&lt;p&gt;Java &amp;amp; Go&lt;/p&gt;&lt;ul&gt;&lt;li&gt;£50k&lt;/li&gt;&lt;/ul&gt;",
          absolute_url: "https://example.com/7",
          first_published: "2026-12-01T00:00:00-05:00",
        },
      ],
    };
    expect(parsers.greenhouse(body, "acme")[0]).toMatchObject({
      externalId: "7",
      company: "Acme",
      locations: ["London"],
      description: "Java & Go\n\n- £50k",
      postedAt: "2026-12-01T05:00:00.000Z",
    });
  });
  it("lever: joins the country and keeps only yearly pay in pounds", () => {
    const base = {
      id: "a",
      text: "Dev",
      country: "GB",
      categories: { location: "Remote", allLocations: ["Remote", "Paris"] },
      hostedUrl: "https://example.com/a",
    };
    const pay = (interval: string, currency: string) => ({
      ...base,
      salaryRange: { min: 50000, max: 60000, currency, interval },
    });
    const jobs = parsers.lever(
      [pay("per-year-salary", "GBP"), pay("per-hour-wage", "GBP"), pay("per-year-salary", "USD")],
      "acme",
    );
    expect(jobs[0]?.locations).toEqual(["Remote, GB", "Paris"]);
    const named = { ...base, categories: { location: "London, United Kingdom" } };
    expect(parsers.lever([named], "acme")[0]?.locations).toEqual(["London, United Kingdom"]);
    expect(jobs.map((j) => j.salary?.min)).toEqual([50000, undefined, undefined]);
  });
  it("ashby: reads salary and second locations", () => {
    const body = {
      jobs: [
        {
          id: "b",
          title: "Dev",
          location: "Berlin",
          secondaryLocations: [{ location: "London" }],
          jobUrl: "https://example.com/b",
          compensation: {
            summaryComponents: [
              { compensationType: "EquityPercentage" },
              {
                compensationType: "Salary",
                interval: "1 YEAR",
                currencyCode: "GBP",
                minValue: 55000,
                maxValue: 70000,
              },
            ],
          },
        },
      ],
    };
    expect(parsers.ashby(body, "acme")[0]).toMatchObject({
      locations: ["Berlin", "London"],
      salary: { min: 55000, max: 70000, predicted: false },
    });
  });
  it("reed: reads British dates", () => {
    const body = {
      totalResults: 1,
      results: [
        {
          jobId: 9,
          jobTitle: "Java Developer",
          employerName: "Acme",
          locationName: "Manchester",
          minimumSalary: 50000,
          maximumSalary: 60000,
          currency: "GBP",
          date: "02/12/2026",
          jobDescription: "Java",
          jobUrl: "https://example.com/9",
        },
      ],
    };
    expect(parsers.reed(body, "search")[0]).toMatchObject({
      locations: ["Manchester, UK"],
      postedAt: "2026-12-02T00:00:00.000Z",
      descriptionComplete: false,
    });
  });
  it("adzuna: marks a guessed salary", () => {
    const body = {
      count: 1,
      results: [
        {
          id: 5,
          title: "<strong>Java</strong> Developer",
          redirect_url: "https://example.com/5",
          salary_min: 51234.5,
          salary_max: 51234.5,
          salary_is_predicted: "1",
        },
      ],
    };
    expect(parsers.adzuna(body, "search")[0]).toMatchObject({
      title: "Java Developer",
      salary: { predicted: true },
    });
  });
  it("refuses an unexpected response instead of reporting no jobs", () => {
    expect(() => parsers.greenhouse({ error: "x" }, "acme")).toThrow();
  });
  it("drops scripts from adverts", () => {
    expect(htmlToText("a<script>alert(1)</script><br>b")).toBe("a\nb");
  });
});

describe("runTasks", () => {
  const env = { ADZUNA_APP_ID: "id", ADZUNA_APP_KEY: "secret-key" };
  it("only searches the sites that have a key", () => {
    expect(planTasks({ lever: ["a"] }, {}).map((t) => t.source)).toEqual(["lever"]);
    expect(new Set(planTasks({}, env).map((t) => t.source))).toEqual(new Set(["adzuna"]));
  });
  it("retries a busy server, survives a broken source and never reports a key", async () => {
    const calls = new Map<string, number>();
    const fetcher = vi.fn(async (input: string | URL | globalThis.Request) => {
      const url = String(input);
      const count = (calls.get(url) ?? 0) + 1;
      calls.set(url, count);
      if (url.includes("adzuna")) throw new TypeError(`cannot reach ${url}`);
      if (url.includes("busy") && count === 1) return new Response("", { status: 429 });
      if (url.includes("gone")) return new Response("", { status: 404 });
      return Response.json([]);
    });
    const tasks = planTasks({ lever: ["busy", "gone"] }, env).slice(0, 3);
    const results = await runTasks(tasks, { fetcher, retryMs: 0 });
    expect(results.map((r) => r.error ?? "ok")).toEqual(["ok", "HTTP 404", "TypeError"]);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("JobStore", () => {
  it("counts new jobs once, closes missing ones and reopens them", () => {
    const store = new JobStore(":memory:");
    const two = [job(), job({ externalId: "2", title: "Java Developer" })];
    expect(store.save("greenhouse", "acme", two, "2026-01-01")).toEqual({ added: 2, closed: 0 });
    expect(store.save("greenhouse", "other", [], "2026-01-02")).toEqual({ added: 0, closed: 0 });
    expect(store.save("greenhouse", "acme", [job()], "2026-01-03")).toEqual({
      added: 0,
      closed: 1,
    });
    expect(store.open().map((j) => j.externalId)).toEqual(["1"]);
    store.save("greenhouse", "acme", two, "2026-01-04");
    expect(store.open()).toHaveLength(2);
    expect(store.open()[0]?.firstSeen).toBe("2026-01-01");
  });
  it("does not close search results that are missing from the next search", () => {
    const store = new JobStore(":memory:");
    store.save("reed", "search", [job({ source: "reed", board: "search" })], "2026-01-01");
    expect(store.save("reed", "search", [], "2026-01-02").closed).toBe(0);
  });
  it("prefers the employer's board over a copy, but keeps two openings on one board", () => {
    const store = new JobStore(":memory:");
    store.save("reed", "search", [job({ source: "reed", board: "search", company: "ACME Ltd" })]);
    store.save("greenhouse", "acme", [job(), job({ externalId: "2" })]);
    expect(store.open().map((j) => j.source)).toEqual(["greenhouse", "greenhouse"]);
  });
});
