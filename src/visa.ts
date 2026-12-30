/**
 * Skilled Worker visa pay rules for occupation code 2134 (programmers and software
 * development professionals), read on 31 December 2026:
 * https://www.gov.uk/guidance/immigration-rules/immigration-rules-appendix-skilled-occupations
 * https://www.gov.uk/skilled-worker-visa/your-job
 * This is the standard rate. People under 26 and some graduates have a lower one.
 */
export const GENERAL_THRESHOLD = 41_700;
export const GOING_RATE = 54_700;
export const GOING_RATE_HOURS = 37.5;

/** The going rate is for a 37.5-hour week and grows with the hours in the contract. */
export function sponsorshipMinimum(weeklyHours = GOING_RATE_HOURS): number {
  return Math.max(GENERAL_THRESHOLD, Math.ceil((GOING_RATE * weeklyHours) / GOING_RATE_HOURS));
}
