// Fails when a file that git would publish contains personal data or a secret.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { findLeaks } from "../src/privacy.ts";

const files = execFileSync("git", ["ls-files", "-z", "-co", "--exclude-standard"], {
  encoding: "utf8",
})
  .split("\0")
  .filter((f) => f && existsSync(f));
const env = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
if (Object.keys(env).length === 0) console.warn("No .env found: only generic patterns checked.");

const leaks = files.flatMap((f) =>
  findLeaks(f, readFileSync(f, "utf8"), env).map((leak) => `${f}: ${leak}`),
);
if (leaks.length > 0) {
  console.error(leaks.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`${files.length} files checked, no personal data found.`);
}
