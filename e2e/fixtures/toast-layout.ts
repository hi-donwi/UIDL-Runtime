import { test, expect } from "@playwright/test";

/** A form that ends at the bottom of the screen, where its buttons are. */
export function toastLayoutTests(stylesheet: string, toast: string) {
  for (const width of [320, 390, 1360]) {
    test(`a toast leaves the button at the end of a form usable at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const button = '<button style="position:fixed;right:32px;bottom:8px;width:160px;height:40px">Save</button>';
      // The page is taller than the screen, so only its own placement can put the toast in view.
      await page.setContent(`<style>${stylesheet}</style><div style="height:2000px"></div>${button}${toast}`);
      const save = page.getByRole("button", { name: "Save" });
      const target = (await save.boundingBox())!;
      const shown = (await page.getByRole("alert").boundingBox())!;
      // A press would time out if the toast took it.
      await save.click({ timeout: 2000 });
      if (width < 768) expect(shown.y + shown.height).toBeLessThan(target.y);
      else expect(shown.y + shown.height).toBeGreaterThan(700);
      expect(shown.y).toBeGreaterThanOrEqual(0);
      expect(shown.x).toBeGreaterThanOrEqual(0);
      expect(shown.x + shown.width).toBeLessThanOrEqual(width);
      await test.info().attach("toast", { body: await page.screenshot(), contentType: "image/png" });
    });
  }
}
