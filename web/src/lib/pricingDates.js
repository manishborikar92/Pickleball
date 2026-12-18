export function pricingLocalDateTime(instant, timeZone) {
  if (!instant) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(instant));
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}T${fields.hour}:${fields.minute}`;
}

export function pricingDateTimeToIso(local, timeZone, original) {
  if (!local) return null;
  if (original && pricingLocalDateTime(original, timeZone) === local) return original;
  const reference = Date.parse(`${local}Z`);
  if (!Number.isFinite(reference)) return null;
  const offsets = new Set([-86400000, 0, 86400000].map((delta) => {
    const sample = reference + delta;
    return Date.parse(`${pricingLocalDateTime(sample, timeZone)}Z`) - sample;
  }));
  const candidates = [...offsets].map((offset) => reference - offset)
    .filter((instant) => pricingLocalDateTime(instant, timeZone) === local);
  return candidates.length === 1 ? new Date(candidates[0]).toISOString() : null;
}
