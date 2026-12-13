export function getOperationalSlots(courts, selectedCourtIds) {
  const selected = selectedCourtIds.map((id) => courts.find((court) => court.court_id === id));
  if (!selected.length || selected.some((court) => !court)) return [];
  const [first, ...rest] = selected;
  return first.slots.map((slot) => ({
    ...slot,
    compatible: rest.every((court) => court.slots.some((candidate) => (
      candidate.start_time === slot.start_time && candidate.end_time === slot.end_time && candidate.status === "available"
    ))),
  }));
}

export function getOperationalRange(slots, start) {
  const index = slots.findIndex((slot) => slot.start_time === start);
  if (index === -1) return [];
  const range = [];
  let next = start;
  for (const slot of slots.slice(index, index + 12)) {
    if (slot.start_time !== next || slot.status !== "available" || !slot.compatible) break;
    range.push(slot);
    next = slot.end_time;
  }
  return range;
}
