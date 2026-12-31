import { test, expect } from "@playwright/test";

export function paginationLayoutTests(stylesheet: string, pagination: string) {
  // Common host integration: action-button styling must not turn a pager into a tall sliver.
  const hostCss = ".meridian-ui button{min-height:40px;border:1px solid #64748b;border-radius:8px;background:#e2e8f0;color:#0f172a}";

  for (const width of [320, 768, 1440]) {
    test(`pagination retains square targets and aligned status at ${width}px under host CSS`, async ({ page }) => {
      await page.setViewportSize({ width, height: 600 });
      const html = pagination;
      await page.setContent(`<style>${stylesheet}</style><style>${hostCss}</style>${html}`);
      const previous = page.getByRole("button", { name: "Previous page" });
      const bounds = await previous.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeGreaterThanOrEqual(32);
      expect(Math.abs(bounds!.width - bounds!.height)).toBeLessThanOrEqual(1);
      const glyph = await previous.locator("svg").boundingBox();
      expect(glyph!.width).toBe(16);
      expect(glyph!.height).toBe(16);
      const next = await page.getByRole("button", { name: "Next page" }).boundingBox();
      expect(Math.abs(next!.y - bounds!.y)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await test.info().attach("pagination", { body: await page.screenshot(), contentType: "image/png" });
    });
  }

  test("U34 pager keeps both arrows together inside a padded catalog at double text size", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.setContent(`<style>${stylesheet} html { font-size: 200% }</style><main style="padding:1.5rem">${pagination}</main>`);
    const previous = await page.getByRole("button", { name: "Previous page" }).boundingBox();
    const next = await page.getByRole("button", { name: "Next page" }).boundingBox();
    expect(previous!.y).toBe(next!.y);
    expect(previous!.x).toBeGreaterThanOrEqual(48);
    expect(next!.x + next!.width).toBeLessThanOrEqual(320 - 48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
