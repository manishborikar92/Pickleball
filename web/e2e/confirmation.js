import { expect } from "@playwright/test";

export async function expectConfirmation(page, message) {
  const status = page.getByRole("status").filter({ hasText: message });
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText(message);
  await expect(status).toHaveAttribute("aria-atomic", "true");
  const dismiss = page.getByRole("button", { name: "Dismiss confirmation" });
  await expect(dismiss).toHaveCount(1);
  const toast = dismiss.locator("..");
  await expect(toast.getByText(message, { exact: true })).toBeVisible();
  await expect(page.getByText(message, { exact: true })).toHaveCount(2);
  return toast;
}
