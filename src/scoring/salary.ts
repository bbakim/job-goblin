import type { Size } from "../companies/company.ts";
import { isUkLocation, type Level, levelOf } from "../jobs/classify.ts";
import type { Job, Salary } from "../jobs/job.ts";
import { fingerprint } from "../jobs/store.ts";
import { type Region, regionOf } from "./region.ts";

export interface PaidJob {
  key: string;
  region: Region;
  level: Level;
  salary: Salary;
}
export interface Estimate {
  low: number;
  high: number;
  /** Where in the range this employer probably is, judged by its size. */
  likely: number;
  adverts: number;
  basis: string;
}

const MIN_ADVERTS = 8;

export function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)] ?? 0;
  const high = sorted[Math.ceil(at)] ?? low;
  return low + (high - low) * (at - Math.floor(at));
}

/** Estimates pay from the adverts that do name a salary. It cannot know the real budget. */
export class SalaryModel {
  #jobs: (PaidJob & { middle: number })[];

  constructor(jobs: PaidJob[]) {
    const once = new Map<string, PaidJob & { middle: number }>();
    for (const job of jobs) {
      const { min, max, period, predicted } = job.salary;
      if (predicted || period !== "year" || !(min || max)) continue;
      const middle = ((min ?? max ?? 0) + (max ?? min ?? 0)) / 2;
      // Agencies repeat an advert many times, which would drown the others.
      once.set(`${job.key}|${job.region}|${middle}`, { ...job, middle });
    }
    this.#jobs = [...once.values()];
  }

  estimate(region: Region, level: Level, size: Size): Estimate | undefined {
    const levelJobs = this.#jobs.filter((j) => j.level === level);
    const outside = (r: Region) => r !== "London area" && r !== "UK, no town";
    const pools: [string, typeof levelJobs][] = [
      [region, levelJobs.filter((j) => j.region === region)],
      ...(outside(region)
        ? [
            ["UK outside London", levelJobs.filter((j) => outside(j.region))] as [
              string,
              typeof levelJobs,
            ],
          ]
        : []),
      ["all UK", levelJobs],
    ];
    for (const [basis, pool] of pools) {
      if (pool.length < MIN_ADVERTS) continue;
      const pay = pool.map((j) => j.middle).sort((a, b) => a - b);
      const at = size === "micro" || size === "small" ? 0.35 : /large/.test(size) ? 0.65 : 0.5;
      return {
        low: Math.round(quantile(pay, 0.25)),
        high: Math.round(quantile(pay, 0.75)),
        likely: Math.round(quantile(pay, at)),
        adverts: pool.length,
        basis: `${level}, ${basis}`,
      };
    }
    return undefined;
  }
}

export const salaryModelOf = (jobs: Job[]) =>
  new SalaryModel(
    jobs.flatMap((job) => {
      if (!job.salary) return [];
      const region = regionOf(job.locations.filter(isUkLocation));
      return [{ key: fingerprint(job), region, level: levelOf(job.title), salary: job.salary }];
    }),
  );
