import { setTimeout as sleep } from "node:timers/promises";
import { isCourseAdvert, isDeveloperRole, isUkLocation } from "./classify.ts";
import type { Job, Source } from "./job.ts";
import { adzunaRequest, boardRequest, parsers, type Request, reedRequest } from "./sources.ts";

export interface Task {
  source: Source;
  board: string;
  request: Request;
}
export interface TaskResult {
  task: Task;
  /** Present when the request worked, even if nothing matched. */
  jobs?: Job[];
  error?: string;
}
export type Boards = Partial<Record<"greenhouse" | "lever" | "ashby", string[]>>;

const KEYWORDS = [
  "java developer",
  "backend engineer",
  "full stack developer",
  "software engineer",
];
const PLACES = ["London", "Manchester", "Birmingham"];

export function planTasks(boards: Boards, env: Record<string, string | undefined>): Task[] {
  const tasks: Task[] = (["greenhouse", "lever", "ashby"] as const).flatMap((source) =>
    (boards[source] ?? []).map((board) => ({
      source,
      board,
      request: boardRequest[source](board),
    })),
  );
  const searches = KEYWORDS.flatMap((words) => [
    ...PLACES.map((place) => [words, place] as const),
    [`${words} remote`, ""] as const,
  ]);
  const reedKey = env.REED_API_KEY?.trim();
  if (reedKey) {
    for (const [words, place] of searches) {
      tasks.push({ source: "reed", board: "search", request: reedRequest(reedKey, words, place) });
    }
  }
  const adzunaId = env.ADZUNA_APP_ID?.trim();
  const adzunaKey = env.ADZUNA_APP_KEY?.trim();
  if (adzunaId && adzunaKey) {
    for (const [words, place] of searches) {
      const request = adzunaRequest(adzunaId, adzunaKey, words, place);
      tasks.push({ source: "adzuna", board: "search", request });
    }
  }
  return tasks;
}

export async function getJson(request: Request, fetcher: typeof fetch = fetch, retryMs = 3000) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetcher(request.url, {
      headers: { Accept: "application/json", ...request.headers },
      signal: AbortSignal.timeout(20_000),
    }).catch((error: unknown) => {
      if (attempt === 1 && error instanceof Error && error.name === "TimeoutError")
        return undefined;
      throw error;
    });
    if (!response) continue;
    if (response.ok) return (await response.json()) as unknown;
    const temporary = response.status === 429 || response.status >= 500;
    // Only the status: nothing about the request, which can carry a key.
    if (!temporary || attempt === 2) throw new Error(`HTTP ${response.status}`);
    await sleep(retryMs);
  }
}

/** Runs all tasks, a few at a time. One failing source does not stop the others. */
export async function runTasks(
  tasks: Task[],
  { fetcher = fetch, concurrency = 8, retryMs = 3000 } = {},
): Promise<TaskResult[]> {
  const queue = tasks.entries();
  const results: TaskResult[] = [];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (const [index, task] of queue) {
        try {
          const body = await getJson(task.request, fetcher, retryMs);
          const jobs = parsers[task.source](body, task.board).filter(
            (job) =>
              isDeveloperRole(job.title) &&
              job.locations.some(isUkLocation) &&
              !isCourseAdvert(job.description),
          );
          results[index] = { task, jobs };
        } catch (error) {
          const name = error instanceof Error ? error.name : "Error";
          const message = error instanceof Error && /^HTTP \d+$/.test(error.message);
          results[index] = { task, error: message ? (error as Error).message : name };
        }
      }
    }),
  );
  return results;
}
