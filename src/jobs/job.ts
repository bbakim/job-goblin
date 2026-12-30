export const SOURCES = ["greenhouse", "lever", "ashby", "reed", "adzuna"] as const;
export type Source = (typeof SOURCES)[number];

export interface Salary {
  min?: number | undefined;
  max?: number | undefined;
  /** The source guessed the figure, the employer did not publish it. */
  predicted: boolean;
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
  /** Reed and Adzuna searches return only the start of the advert. */
  descriptionComplete: boolean;
  url: string;
  postedAt?: string | undefined;
  salary?: Salary | undefined;
}
