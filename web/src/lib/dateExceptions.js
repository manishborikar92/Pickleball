export function exceptionDraft(row, today) {
  return {
    exception_date: row?.exception_date ?? today,
    court_id: row?.court_id,
    exception_type: row?.exception_type ?? "",
    open_time: row?.open_time ?? "",
    close_time: row?.close_time ?? "",
    reason: row?.reason ?? "",
  };
}

export function exceptionInput({ exception_date, court_id, exception_type, open_time, close_time, reason }) {
  return {
    exception_date, court_id, exception_type, reason: reason.trim() || null,
    ...(exception_type !== "closed" && { open_time, close_time }),
  };
}

export function exceptionChanges(input, row) {
  return Object.fromEntries(Object.entries(input).filter(([key, value]) => value !== row[key]));
}

export function rebaseExceptionDraft(draft, original, latest) {
  const before = exceptionDraft(original);
  const current = exceptionDraft(latest);
  // A change to the type or either time carries the whole window.
  const effect = ["exception_type", "open_time", "close_time"];
  const effectChanged = effect.some(key => draft[key] !== before[key]);
  for (const key of Object.keys(current)) {
    if (draft[key] !== before[key] || (effectChanged && effect.includes(key))) current[key] = draft[key];
  }
  return current;
}
