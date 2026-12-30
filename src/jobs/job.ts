export const SOURCES = ["greenhouse", "lever", "ashby", "reed"] as const;
export type Source = (typeof SOURCES)[number];

export interface Salary {
  min?: number | undefined;
  max?: number | undefined;
  /** Day and hour rates belong to contract work. */
  period: "year" | "day" | "hour";
}

export interface Job {
  source: Source;
  /** Board name for employer boards, "search" for job sites. */
  board: string;
  externalId: string;
  title: string;
  company: string;
  locations: string[];
  description: string;
  /** A Reed search returns only the start of the advert. */
  descriptionComplete: boolean;
  url: string;
  postedAt?: string | undefined;
  salary?: Salary | undefined;
}
