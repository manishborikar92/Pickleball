export function adminLockoutMessage(lockedUntil) {
  const date = typeof lockedUntil === "string" ? new Date(lockedUntil) : null;
  if (!date || Number.isNaN(date.getTime())) return "Account locked due to too many failed attempts. Please try again later.";
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(date);
  return `Account locked due to too many failed attempts. Try again at ${time} IST.`;
}
