const UK_COUNTRY =
  /\b(united kingdom|uk|gb|gbr|great britain|england|scotland|(?<!new south )wales|northern ireland)\b/i;
const UK_CITY =
  /\b(london|manchester|birmingham|leeds|liverpool|bristol|sheffield|nottingham|reading|edinburgh|glasgow|cardiff|belfast|newcastle|cambridge|oxford|coventry|leicester|brighton|milton keynes|stockport|warrington|salford|wolverhampton|solihull|slough|southampton|york)\b/i;
/** London, Ontario; Cambridge, MA; Birmingham, Alabama; New York; Newcastle, Australia. */
const ELSEWHERE =
  /\b(usa?|united states|canada|ontario|australia|nsw|ireland|new york|massachusetts|alabama|kentucky|pennsylvania)\b|,\s*(MA|AL|KY|PA|NY|ON|CA|OH)\b/i;

export function isUkLocation(location: string): boolean {
  if (UK_COUNTRY.test(location)) return true;
  return UK_CITY.test(location) && !ELSEWHERE.test(location);
}

const DEVELOPER =
  /\b(software|back[- ]?end|full[- ]?stack|front[- ]?end|java|typescript|react|golang|go|web|platform|product|application|integration)\b.*\b(engineer|developer|programmer)\b|\b(engineer|developer)\b.*\b(software|back[- ]?end|full[- ]?stack|java|platform)\b|^developer\b/i;
const OTHER_FIELD =
  /\b(sales|solutions?|support|escalations?|success|test|qa|sdet|hardware|embedded|firmware|android|ios|mobile|machine learning|ml|network|security|electrical|mechanical|marketing|manager|director|advocate|relations)\b/i;

export const isDeveloperRole = (title: string) => DEVELOPER.test(title) && !OTHER_FIELD.test(title);

/** Courses sold as jobs: "self-funded", "no prior experience required". */
export const isCourseAdvert = (description: string) =>
  /\bself[- ]funded\b|\btrain online at your own pace\b/i.test(description);

export type Level = "junior" | "mid" | "senior";

/** Titles without a level count as mid, the usual meaning of a plain "Software Engineer". */
export function levelOf(title: string): Level {
  if (
    /\b(senior|snr|sr|staff|principal|lead|head|architect|expert|distinguished|vp)\b/i.test(title)
  ) {
    return "senior";
  }
  if (
    /\b(junior|jr|graduate|grad|intern|internship|apprentice|placement|trainee|entry[- ]level|new grad)\b/i.test(
      title,
    )
  ) {
    return "junior";
  }
  return "mid";
}
