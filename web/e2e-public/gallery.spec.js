import { expect, test } from "@playwright/test";

const tourPath = "/gallery/venue-photo-tour.mp4";
const courtPhoto = "Courts under floodlights";
const portraitPhoto = "Courtside at night";
const tourTitle = "Venue photo tour";

function openButton(page, title) {
  return page.getByRole("button", { name: `Open ${title}`, exact: true });
}

test("the Gallery is public, discoverable and has responsive image previews", async ({ page, request }) => {
  const videoRequests = [];
  page.on("request", (videoRequest) => {
    if (new URL(videoRequest.url()).pathname === tourPath) videoRequests.push(videoRequest);
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Gallery", exact: true })).toHaveAttribute("href", "/gallery");
  await page.getByRole("link", { name: "View gallery" }).click();
  await expect(page).toHaveURL("/gallery");
  await expect(page).toHaveTitle("Gallery | Baseline Arena");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://baselinearena.in/gallery");
  await expect(page.getByRole("banner").getByRole("link", { name: "Go to Baseline Arena homepage" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", { name: "Gallery", level: 1 })).toBeVisible();

  const media = page.getByRole("list", { name: "Gallery media" });
  const firstPhoto = media.getByRole("img", { name: /Two blue and green outdoor pickleball courts/ });
  await expect.poll(() => firstPhoto.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(firstPhoto).toHaveAttribute("sizes", /65vw/);
  await expect(firstPhoto).toHaveAttribute("loading", "lazy");
  await expect(media.getByRole("button", { name: /^Open / })).toHaveCount(6);
  await expect(media.getByRole("button").nth(1)).toHaveAccessibleName(`Open ${tourTitle}`);
  await expect(page.locator("video")).toHaveCount(0);
  expect(videoRequests).toHaveLength(0);

  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  expect(await sitemap.text()).toContain("<loc>https://baselinearena.in/gallery</loc>");

  await page.getByRole("contentinfo").getByRole("link", { name: "About Us" }).click();
  await expect(page).toHaveURL("/about");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Outdoor Pickleball Hub");
  await page.getByRole("contentinfo").getByRole("link", { name: "Gallery", exact: true }).click();
  await expect(page).toHaveURL("/gallery");
});

test("media filters and next and previous actions follow the visible collection", async ({ page }) => {
  await page.goto("/gallery");
  const filters = page.getByRole("group", { name: "Filter gallery media" });
  const media = page.getByRole("list", { name: "Gallery media" });
  await expect(filters.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  await filters.getByRole("button", { name: "Videos" }).click();
  await expect(filters.getByRole("button", { name: "Videos" })).toHaveAttribute("aria-pressed", "true");
  await expect(media.getByRole("button")).toHaveCount(1);
  await expect(page.locator("video")).toHaveCount(0);
  await openButton(page, tourTitle).click();
  const videoDialog = page.getByRole("dialog", { name: tourTitle });
  await expect(videoDialog.getByRole("button", { name: "Next item" })).toHaveCount(0);
  await videoDialog.getByRole("button", { name: "Close viewer" }).click();

  await filters.getByRole("button", { name: "Photos" }).click();
  await expect(media.getByRole("button")).toHaveCount(5);
  const trigger = openButton(page, courtPhoto);
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const next = dialog.getByRole("button", { name: "Next item" });
  await next.click();
  await expect(dialog).toHaveAccessibleName(portraitPhoto);
  await dialog.getByRole("button", { name: "Previous item" }).click();
  await expect(dialog).toHaveAccessibleName(courtPhoto);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await filters.getByRole("button", { name: "All" }).click();

  await trigger.click();
  await next.click();
  await expect(dialog).toHaveAccessibleName(tourTitle);
  await expect(dialog.locator("video")).toBeVisible();
  await next.click();
  await expect(dialog).toHaveAccessibleName(portraitPhoto);
  await expect(dialog.locator("video")).toHaveCount(0);
});

test("Gallery tiles keep their reading order across the two- and three-column layouts", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/gallery");
  const gallery = page.getByRole("list", { name: "Gallery media" });
  const measure = () => gallery.evaluate((list) => [...list.children].map((tile) => {
    const { x, y, width, height } = tile.getBoundingClientRect();
    return { x, y, width, height };
  }));
  const [first, second, third] = await measure();
  expect(first.width).toBeCloseTo(first.height);
  expect(second.y).toBeCloseTo(first.y);
  expect(third.x).toBeCloseTo(first.x);
  expect(third.y).toBeGreaterThan(second.y);

  await page.setViewportSize({ width: 1024, height: 768 });
  const [feature, rightTop, rightBottom, secondRow] = await measure();
  expect(feature.width).toBeGreaterThan(rightTop.width * 2);
  expect(feature.height).toBeGreaterThan(rightTop.height * 2);
  expect(rightTop.y).toBeCloseTo(feature.y);
  expect(rightBottom.x).toBeCloseTo(rightTop.x);
  expect(secondRow.x).toBeCloseTo(feature.x);
  expect(secondRow.y).toBeGreaterThan(rightBottom.y);
});

test("keyboard users can open a full photo, stay in the modal and return to its trigger", async ({ page }) => {
  await page.goto("/gallery");
  const trigger = openButton(page, courtPhoto);
  await trigger.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: courtPhoto });
  const close = dialog.getByRole("button", { name: "Close viewer" });
  const photo = dialog.getByRole("img", { name: /Two blue and green/ });
  await expect(dialog).toBeVisible();
  await expect(close).toBeFocused();
  await expect(close).not.toHaveCSS("box-shadow", "none");
  await expect.poll(() => photo.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(photo).toHaveCSS("object-fit", "contain");
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  await page.getByRole("link", { name: "About Us" }).evaluate((link) => link.focus());
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(trigger).not.toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
});

test("the local video plays, pauses and seeks with native controls available", async ({ page, request }) => {
  const range = await request.get(tourPath, { headers: { Range: "bytes=0-31" } });
  expect(range.status()).toBe(206);
  expect(range.headers()["content-type"]).toBe("video/mp4");
  expect(range.headers()["content-range"]).toMatch(/^bytes 0-31\/\d+$/);
  expect(await range.body()).toHaveLength(32);

  await page.goto("/gallery");
  const trigger = openButton(page, tourTitle);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: tourTitle });
  const video = dialog.locator("video");
  await expect(dialog).toHaveAccessibleDescription(/A silent slideshow/);
  await expect(video).toHaveJSProperty("controls", true);
  await expect(video).toHaveJSProperty("playsInline", true);
  await expect(video).toHaveJSProperty("paused", true);
  await expect.poll(() => video.evaluate((player) => player.duration)).toBeGreaterThan(10);
  await video.evaluate((player) => player.play());
  await expect.poll(() => video.evaluate((player) => player.currentTime)).toBeGreaterThan(0.2);
  await video.evaluate((player) => player.pause());
  await expect(video).toHaveJSProperty("paused", true);
  await video.evaluate((player) => { player.currentTime = 8; });
  await expect.poll(() => video.evaluate((player) => !player.seeking && player.currentTime === 8)).toBe(true);
  await dialog.getByRole("button", { name: "Close viewer" }).click();
  await expect(video).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(video).toHaveJSProperty("currentTime", 0);
  await expect(video).toHaveJSProperty("paused", true);
});

test("a failed photo thumbnail can retry independently", async ({ page }) => {
  const photoRequest = (url) => url.pathname === "/_next/image" && url.searchParams.get("url") === "/court-1.png";
  await page.route(photoRequest, (route) => route.abort());
  await page.goto("/gallery");
  const card = page.getByRole("listitem").filter({ has: openButton(page, portraitPhoto) });
  await expect(card.getByRole("alert")).toHaveText("Photo preview unavailable.");
  await expect(openButton(page, courtPhoto)).toBeVisible();
  await page.unroute(photoRequest);
  await card.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => card.getByRole("img").evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
});

test("the tour preview retries when one of its two stills fails", async ({ page }) => {
  const posterRequest = (url) => url.pathname === "/_next/image" && url.searchParams.get("url") === "/court-3.png";
  await page.route(posterRequest, (route) => route.abort());
  await page.goto("/gallery");
  const card = page.getByRole("listitem").filter({ has: openButton(page, tourTitle) });
  await expect(card.getByRole("alert")).toHaveText("Video preview unavailable.");
  await page.unroute(posterRequest);
  await card.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => card.locator("img").evaluateAll((images) => images.filter((image) => image.naturalWidth > 0).length)).toBe(2);
  await expect(page.locator("video")).toHaveCount(0);
});

test("a failed video can retry without closing the viewer", async ({ page }) => {
  await page.route(`**${tourPath}`, (route) => route.abort());
  await page.goto("/gallery");
  await openButton(page, tourTitle).click();
  const dialog = page.getByRole("dialog", { name: tourTitle });
  await expect(dialog.getByRole("alert")).toHaveText("This video could not load.");
  await page.unroute(`**${tourPath}`);
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => dialog.locator("video").evaluate((player) => player.readyState)).toBeGreaterThan(0);
});

test.describe("touch viewport", () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

  test("the portrait image and player fit on a narrow phone and in short landscape", async ({ page }) => {
    await page.goto("/gallery");
    await openButton(page, portraitPhoto).tap();
    const photoDialog = page.getByRole("dialog", { name: portraitPhoto });
    await expect(photoDialog).toBeInViewport({ ratio: 1 });
    await expect(photoDialog.getByRole("img")).toBeInViewport({ ratio: 1 });
    await photoDialog.getByRole("button", { name: "Close viewer" }).tap();
    await expect(openButton(page, portraitPhoto)).toBeFocused();

    await page.setViewportSize({ width: 780, height: 360 });
    await openButton(page, tourTitle).tap();
    const videoDialog = page.getByRole("dialog", { name: tourTitle });
    const player = videoDialog.locator("video");
    await expect(player).toBeInViewport({ ratio: 1 });
    await expect(player).toHaveJSProperty("controls", true);
    await expect(videoDialog.getByRole("button", { name: "Close viewer" })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(780);

    await page.setViewportSize({ width: 568, height: 320 });
    await expect(player).toBeInViewport({ ratio: 1 });
    await expect(videoDialog.getByText(/A silent slideshow/)).toBeInViewport({ ratio: 1 });
    await expect.poll(() => videoDialog.evaluate((dialog) => dialog.scrollHeight - dialog.clientHeight)).toBe(0);
  });
});

test.describe("touch navigation", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 740 }, reducedMotion: "reduce" });

  test("information navigation scrolls, supports touch selection and keeps the active page in view", async ({ page }) => {
    await page.goto("/about");
    const nav = page.getByRole("navigation", { name: "Information pages" });
    const links = nav.getByRole("link");
    await expect(links).toHaveCount(4);
    await expect(nav).toHaveCSS("scroll-behavior", "auto");
    await expect(nav).toHaveCSS("overflow-x", "auto");
    const distance = await nav.evaluate(element => element.scrollWidth - element.clientWidth);
    expect(distance).toBeGreaterThan(0);
    const tops = await links.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
    const privacy = nav.getByRole("link", { name: "Privacy Policy" });
    await nav.evaluate(element => element.scrollTo({ left: element.scrollWidth }));
    await expect.poll(() => nav.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    await nav.evaluate(element => element.scrollTo({ left: 0 }));
    await expect.poll(() => nav.evaluate(element => element.scrollLeft)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await nav.evaluate(element => element.scrollTo({ left: element.scrollWidth }));
    await privacy.tap();
    await expect(page).toHaveURL("/privacy");
    await page.reload();
    await expect(privacy).toHaveAttribute("aria-current", "page");
    await expect.poll(async () => {
      const [item, row] = await Promise.all([privacy.boundingBox(), nav.boundingBox()]);
      return item.x + item.width - row.x - row.width;
    }).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(nav).toHaveCSS("flex-direction", "column");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(768);

    await page.goto("/gallery");
    await page.setViewportSize({ width: 320, height: 740 });
    const filters = page.getByRole("group", { name: "Filter gallery media" });
    await expect(filters).toHaveCSS("flex-wrap", "nowrap");
    await expect(filters).toHaveCSS("overflow-x", "auto");
    await filters.getByRole("button", { name: "Videos" }).tap();
    await expect(filters.getByRole("button", { name: "Videos" })).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });
});
