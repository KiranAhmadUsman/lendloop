import { fail } from "./errors";

export function cleanText(label: string, value: string, max: number) {
  const text = value.trim();
  if (!text) fail("INVALID", `${label} is required.`);
  if (text.length > max) {
    fail("INVALID", `${label} must be ${max} characters or fewer.`);
  }
  return text;
}

export function toDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Accepts only real calendar days, so 2027-02-30 is rejected. */
export function assertDay(label: string, value: string) {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Date.parse(`${value}T00:00:00Z`)
    : NaN;
  if (Number.isNaN(ms) || toDay(ms) !== value) {
    fail("INVALID", `${label} is not a valid date.`);
  }
  return ms;
}
