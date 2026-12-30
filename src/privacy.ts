const SECRET_PATTERNS: [string, RegExp][] = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/],
  ["API key", /\bsk-[A-Za-z0-9_-]{20,}/],
  ["AWS key", /\bAKIA[A-Z0-9]{16}\b/],
];
const PRIVATE_FILES =
  /(^|\/)(\.env(?!\.example$)[^/]*|profile(?!\.example\.yaml$)[^/]*\.yaml)$|\.(pdf|docx|jpe?g|png|heic|sqlite|db)$/i;

/** Values that are public anyway: the repository itself lives under this account. */
const PUBLIC_KEYS = new Set(["GITHUB_URL"]);

const squash = (s: string) => s.toLocaleLowerCase("en").replace(/[\s()-]/g, "");

/** Lists what is wrong with a file, without repeating the private value itself. */
export function findLeaks(
  path: string,
  content: string,
  env: Record<string, string | undefined>,
): string[] {
  const leaks: string[] = [];
  if (PRIVATE_FILES.test(path)) leaks.push("private file type");
  for (const [name, pattern] of SECRET_PATTERNS) if (pattern.test(content)) leaks.push(name);
  const squashed = squash(content);
  for (const [key, value] of Object.entries(env)) {
    if (PUBLIC_KEYS.has(key) || !value || value.trim().length < 6) continue;
    if (squashed.includes(squash(value))) leaks.push(`value of ${key}`);
  }
  return leaks;
}
