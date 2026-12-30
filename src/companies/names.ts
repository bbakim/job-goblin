const LEGAL = /\b(ltd|limited|plc|llp|lp|inc|uk)\b/g;
/** Words that often follow a trading name: "Monzo" -> "Monzo Bank Ltd". */
const FILLER = new Set(
  "bank europe group holding holdings international operations payments platform services software solutions systems technologies technology trading".split(
    " ",
  ),
);

/** "The Acme (UK) Limited" and "ACME" are the same name. */
export function coreName(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(LEGAL, " ")
    .replace(/^\s*the\b/, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type NameFit = "same" | "similar" | "different";

export function compareNames(tradingName: string, registeredName: string): NameFit {
  const wanted = coreName(tradingName);
  const found = coreName(registeredName);
  if (!wanted || !found) return "different";
  if (wanted === found || wanted.replaceAll(" ", "") === found.replaceAll(" ", "")) return "same";
  const rest = found.startsWith(`${wanted} `) ? found.slice(wanted.length + 1).split(" ") : [];
  return rest.length > 0 && rest.every((word) => FILLER.has(word)) ? "similar" : "different";
}

const AGENCY_NAME =
  /recruit|staffing|resourcing|talent|personnel|headhunt|\bsearch\b|\bhays\b|adecco|akkodis|michael page|robert walters|efinancialcareers|harnham|lorien|\bhireful\b/i;
const AGENCY_TEXT =
  /\b(my|our) client\b|\bon behalf of (my|our|a|an)\b|\bclient (is|are) (looking|seeking)|\brecruiting for (a|an|my|our)\b|\bworking with an? [^.]{0,60}\blooking to (hire|recruit)\b/i;

/** An agency advert hides the real employer, so company facts would be about the wrong firm. */
export function looksLikeAgency(name: string, adverts: string[]): boolean {
  if (AGENCY_NAME.test(name)) return true;
  const hits = adverts.filter((text) => AGENCY_TEXT.test(text)).length;
  return hits > 0 && hits * 2 >= adverts.length;
}
