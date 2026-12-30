const WORDS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  ten: 10,
};
const YEARS =
  /(?<before>[^.\n]{0,25}?)\b(?<low>\d{1,2}|two|three|four|five|six|seven|eight|ten)\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs)\b['’]?(?<after>[^.\n]{0,70})/gi;
const NOT_A_REQUIREMENT =
  /\b(last|past|next|after|every|over|for|within|founded|just)\s+(the\s+)?(last\s+|past\s+|next\s+)?$/i;

/** The highest number of years of experience the advert asks for. "3-5 years" counts as 3. */
export function requiredYears(text: string): number | undefined {
  let highest: number | undefined;
  for (const { groups } of text.matchAll(YEARS)) {
    const { before = "", low = "", after = "" } = groups ?? {};
    if (NOT_A_REQUIREMENT.test(before) || /^\W*(of )?(service|old)\b|residen/i.test(after))
      continue;
    if (!/experience|^\s*(of\s+)?(working|developing|building|in|as)\b/i.test(after)) continue;
    const years = WORDS[low.toLowerCase()] ?? Number(low);
    if (years <= 15) highest = Math.max(highest ?? 0, years);
  }
  return highest;
}

const OFFERED =
  /\bwe (do|can|will|are able to|are happy to) (offer |provide )?(visa )?sponsor|\bvisa sponsorship (is )?(available|offered|provided|where applicable)|\b(offer|provide)s? visa sponsorship\b/i;
const REFUSED =
  /\b(unable|not able|cannot|can['’]?t|can ?not|do not|don['’]t|does not|doesn['’]t|won['’]t|not)\b[^.\n]{0,45}\bsponsor|\bno (visa )?sponsorship|\bwithout (the need for )?(visa |employer )?sponsorship|\bsponsorship (is )?(not|unavailable)/i;

/** What the advert itself says about sponsoring a visa. */
export function sponsorshipIn(text: string): "offered" | "refused" | undefined {
  // "We do sponsor visas! However, we aren't able to for every role" is an offer.
  const offered = text.match(OFFERED);
  const refused = text.match(REFUSED);
  if (refused && (!offered || (refused.index ?? 0) <= (offered.index ?? 0))) return "refused";
  return offered ? "offered" : undefined;
}

/** UK clearance usually needs several years of residence in the UK. */
export const needsClearance = (text: string) =>
  /\b(uk|sc|dv|national)[\s-]+(security )?(clearance|cleared)\b|\bsecurity cleared\b|\bsecurity clearance\b(?![^.\n]{0,20}\bus\b)/i.test(
    text.replace(/\b(us|u\.s\.) security clearance\b/gi, ""),
  );

export function weeklyHours(text: string): number | undefined {
  const match = text.match(
    /\b(3[5-9]|4[0-8])(\.\d+)?[\s-]*(?:hours?|hrs)[\s-]*(?:(?:per|a|\/)[\s-]*)?week\b/i,
  );
  return match ? Number(`${match[1]}${match[2] ?? ""}`) : undefined;
}
