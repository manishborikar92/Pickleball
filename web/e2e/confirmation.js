import { expect } from "@playwright/test";

export async function expectConfirmation(page, message) {
  const status = page.getByRole("status").filter({ hasText: message });
  await expect(status).toHaveCount(1);
  await expect(status).toHaveText(message);
  await expect(status).toHaveAttribute("aria-atomic", "true");
  await expect(page.getByText(message, { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Dismiss confirmation" })).toBeVisible();
  return status;
}
