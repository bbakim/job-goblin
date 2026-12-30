export type Region =
  "London area" | "Manchester area" | "Birmingham area" | "UK, no town" | "other UK";

const AREAS: [Region, RegExp, string][] = [
  [
    "London area",
    /\b(london|canary wharf|croydon|watford|slough|reading|st albans|luton|guildford|wimbledon|uxbridge)\b/i,
    "E EC N NW SE SW W WC BR CR DA EN HA IG KT RM SM TW UB",
  ],
  [
    "Manchester area",
    /\b(manchester|salford|stockport|bolton|oldham|rochdale|bury|wigan|warrington|altrincham|macclesfield|cheshire|liverpool)\b/i,
    "M SK OL BL WN WA L",
  ],
  [
    "Birmingham area",
    /\b(birmingham|saltley|solihull|coventry|wolverhampton|walsall|dudley|west bromwich|west midlands|warwick|leamington|redditch|worcester|worcestershire|tamworth)\b/i,
    "B CV DY WS WV WR",
  ],
];
const POSTCODE = /^([A-Z]{1,2})\d[A-Z\d]? ?\d[A-Z]{2}\b/i;
const COUNTRY_ONLY =
  /^((remote|hybrid|uk|gb|united kingdom|england|international)[\s,/()-]*)+( locations)?$/i;

/** Expects UK locations only. The first known area wins, in the order of the list above. */
export function regionOf(locations: string[]): Region {
  for (const [region, towns, postcodes] of AREAS) {
    const hit = locations.some((l) => {
      const area = l.match(POSTCODE)?.[1]?.toUpperCase();
      return area ? postcodes.split(" ").includes(area) : towns.test(l);
    });
    if (hit) return region;
  }
  return locations.some((l) => COUNTRY_ONLY.test(l.trim())) ? "UK, no town" : "other UK";
}

export const isRemote = (locations: string[], text: string) =>
  locations.some((l) => /\bremote\b/i.test(l)) ||
  /\b(fully|100%|completely) remote\b|\bremote[- ]first\b|\bremote (role|position|within|across|anywhere)\b/i.test(
    text,
  );
