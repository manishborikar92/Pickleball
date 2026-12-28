import { expect, test } from "@playwright/test";
import { join } from "node:path";

// Capture only on an explicit audit run. Review the output before publishing assets.
export async function capture(page, id, target = page.locator("main:visible"), mask = []) {
  if (process.env.ADMIN_GUIDE_CAPTURE !== "1") return;
  await expect(target).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  await target.screenshot({
    path: join(test.info().project.outputDir, "guide", id + ".png"),
    animations: "disabled",
    caret: "hide",
    mask,
    maskColor: "#292d1e",
  });
}
