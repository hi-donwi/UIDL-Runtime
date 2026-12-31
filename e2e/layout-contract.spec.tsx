import { paginationLayoutTests } from "./fixtures/pagination-layout";
import { toastLayoutTests } from "./fixtures/toast-layout";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";

const stylesheet = readFileSync("dist/style.css", "utf8");
const fixtures = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "e2e/fixtures/render-layout.ts"], { encoding: "utf8" })) as { pagination: string; toast: string; light: string; dark: string; signatures: string; deliveryNote: string; prints: Record<"light" | "dark", string>; shell: string; shellUnthemed: string; landing: string; list: string; console: string; badge: string; dialogs: Record<"short" | "long", string>; projected?: string };
paginationLayoutTests(stylesheet, fixtures.pagination);
toastLayoutTests(stylesheet, fixtures.toast);

function contrast(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const values = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

for (const width of [320, 1440]) {
  test(`signature spaces keep their height inside a Row of Columns at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures.signatures}`);
    for (const id of ["maker", "checker"]) {
      const space = await page.locator(`[data-node-id="${id}-space"]`).boundingBox();
      const label = await page.locator(`[data-node-id="${id}-label"]`).boundingBox();
      const name = await page.locator(`[data-node-id="${id}-name"]`).boundingBox();
      expect(space!.height).toBeGreaterThanOrEqual(56);
      expect(name!.y - (label!.y + label!.height)).toBeGreaterThanOrEqual(56);
    }
  });
}

// An A4 page is 794 CSS pixels wide.
for (const width of [320, 794, 1440]) {
  test(`delivery note sets its addresses and signatures side by side where they fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures.deliveryNote}`);
    for (const ids of [["dn-sender", "dn-receiver"], ["sign-gudang", "sign-driver", "sign-cust"]]) {
      const boxes = [];
      for (const id of ids) boxes.push((await page.locator(`[data-node-id="${id}"]`).boundingBox())!);
      for (const [index, box] of boxes.entries()) {
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        const before = boxes[index - 1];
        if (!before) continue;
        if (width >= 794) {
          expect(Math.abs(box.y - before.y)).toBeLessThanOrEqual(1);
          expect(box.x).toBeGreaterThanOrEqual(before.x + before.width);
        } else {
          expect(box.y).toBeGreaterThanOrEqual(before.y + before.height);
        }
      }
    }
    await test.info().attach("delivery-note", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [320, 768, 1440]) {
    test(`administration form has bounded fields and separated actions at ${width}px in ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.setContent(`<style>${stylesheet}</style>${fixtures[theme]}`);
      const name = await page.getByLabel("Name", { exact: true }).boundingBox();
      const email = await page.getByLabel("Owner email").boundingBox();
      expect(name!.width).toBeLessThanOrEqual(672);
      expect(email!.y - (name!.y + name!.height)).toBeGreaterThanOrEqual(16);
      const save = await page.getByRole("button", { name: "Save configuration" }).boundingBox();
      const reload = await page.getByRole("button", { name: "Reload configuration" }).boundingBox();
      const gap = reload!.y >= save!.y + save!.height
        ? reload!.y - (save!.y + save!.height)
        : reload!.x - (save!.x + save!.width);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(save!.height).toBeGreaterThanOrEqual(40);
      expect(save!.width).toBeLessThanOrEqual(260);
      const foreground = await page.getByText("Basic workspace details.", { exact: true }).evaluate(el => getComputedStyle(el).color);
      const background = await page.locator("main").evaluate(el => getComputedStyle(el).backgroundColor);
      expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole("button", { name: "Save configuration" }).focus();
      expect(await page.getByRole("button", { name: "Save configuration" }).evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe("none");
      await test.info().attach("administration-form", { body: await page.screenshot(), contentType: "image/png" });
    });
  }
}

// Paper has no hover or zoom: every line of a print format has to meet WCAG AA contrast.
for (const mode of ["light", "dark"] as const) {
  test(`print formats keep their text readable in the ${mode} theme`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 1200 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures.prints[mode]}`);
    const faint = await page.evaluate(() => {
      // A canvas turns every CSS colour, `color-mix()` included, into the bytes it paints.
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const rgba = (value: string) => {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = value;
        canvas.fillRect(0, 0, 1, 1);
        return [...canvas.getImageData(0, 0, 1, 1).data];
      };
      const luminance = (color: number[]) => color.slice(0, 3)
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
      const behind = (element: Element) => {
        const layers: number[][] = [];
        for (let each: Element | null = element; each; each = each.parentElement) {
          const color = rgba(getComputedStyle(each).backgroundColor);
          if (color[3]! > 0) layers.push(color);
          if (color[3] === 255) break;
        }
        return layers.reverse().reduce((below, layer) => below.map((value, index) => layer[index]! * (layer[3]! / 255) + value * (1 - layer[3]! / 255)), [255, 255, 255]);
      };
      const found: string[] = [];
      for (const element of document.querySelectorAll<HTMLElement>("p[data-node-id], span[data-node-id], h1[data-node-id], h2[data-node-id], h3[data-node-id]")) {
        if (!element.textContent?.trim() || !element.offsetWidth) continue;
        const style = getComputedStyle(element);
        const [light, dark] = [luminance(rgba(style.color)), luminance(behind(element))].sort((a, b) => b - a);
        const ratio = (light! + 0.05) / (dark! + 0.05);
        const size = parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5)) found.push(`${element.closest("section")!.dataset.format}: ${element.dataset.nodeId} ${ratio.toFixed(2)}`);
      }
      return found;
    });
    expect(faint).toEqual([]);
  });
}

// A host may render without a theme, which leaves token references unresolved.
for (const [theme, fixture] of [["a theme", "shell"], ["no theme", "shellUnthemed"]] as const) {
  for (const width of [768, 1440]) {
    test(`application shell with ${theme} keeps its sidebar beside the page at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.setContent(`<style>${stylesheet}</style>${fixtures[fixture]}`);
      const sidebar = page.locator('[data-node-id="shell-hr-sidebar"]');
      const side = (await sidebar.boundingBox())!;
      const main = (await page.locator('[data-node-id="shell-hr-main"]').boundingBox())!;
      expect(side.width).toBe(256);
      expect(side.height).toBeGreaterThanOrEqual(800);
      expect(main.x).toBe(side.x + side.width);
      expect(main.y).toBe(side.y);
      expect(main.x + main.width).toBeLessThanOrEqual(width);
      await expect(sidebar).toHaveCSS("border-right-width", "1px");
      // A line, not a rule drawn in the text colour.
      const [line, ink] = await sidebar.evaluate((el) => [getComputedStyle(el).borderRightColor, getComputedStyle(el).color]);
      expect(line).not.toBe(ink);
      await expect(page.locator('[data-node-id="row-name-label"]')).toHaveCSS("padding-left", "16px");
      await test.info().attach("shell", { body: await page.screenshot(), contentType: "image/png" });
    });
  }

  test(`application shell with ${theme} stacks its sidebar above the page on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures[fixture]}`);
    const side = (await page.locator('[data-node-id="shell-hr-sidebar"]').boundingBox())!;
    const main = (await page.locator('[data-node-id="shell-hr-main"]').boundingBox())!;
    expect(side.width).toBe(390);
    expect(main.width).toBe(390);
    expect(main.y).toBe(side.y + side.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await test.info().attach("shell-phone", { body: await page.screenshot(), contentType: "image/png" });
  });
}

for (const width of [390, 1280]) {
  test(`landing page sets its hero and feature cards side by side only where they fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures.landing}`);
    const box = async (id: string) => (await page.locator(`[data-node-id="${id}"]`).boundingBox())!;
    const [copy, panel] = [await box("hero-copy"), await box("hero-panel")];
    const cards = [await box("feature-1"), await box("feature-2"), await box("feature-3")];
    if (width < 768) {
      expect(panel.y).toBeGreaterThanOrEqual(copy.y + copy.height);
      expect(cards[1]!.y).toBeGreaterThanOrEqual(cards[0]!.y + cards[0]!.height);
      expect(cards[2]!.y).toBeGreaterThanOrEqual(cards[1]!.y + cards[1]!.height);
    } else {
      expect(panel.x).toBeGreaterThanOrEqual(copy.x + copy.width);
      expect(cards[1]!.x).toBeGreaterThanOrEqual(cards[0]!.x + cards[0]!.width);
      expect(cards[2]!.x).toBeGreaterThanOrEqual(cards[1]!.x + cards[1]!.width);
      expect(Math.abs(cards[2]!.y - cards[0]!.y)).toBeLessThanOrEqual(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await test.info().attach("landing", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  });
}

for (const width of [390, 1360]) {
  test(`filter panel lies above the table head and its controls share one width at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.setContent(`<style>${stylesheet}</style>${fixtures.list}`);
    const panel = (await page.getByRole("dialog", { name: "Filter" }).boundingBox())!;
    const head = (await page.locator("thead").boundingBox())!;
    expect(panel.y + panel.height).toBeGreaterThan(head.y + head.height);
    expect(panel.x).toBeGreaterThanOrEqual(0);
    const controls = page.locator('[data-node-id="filter-popover"]').locator("input, button");
    const widths = await controls.evaluateAll(all => all.map(one => Math.round(one.getBoundingClientRect().width)));
    expect(widths.length).toBeGreaterThanOrEqual(3);
    expect(new Set(widths).size, widths.join(", ")).toBe(1);
    const covered = await controls.evaluateAll(all => all.filter(one => {
      const box = one.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !(top && (one.contains(top) || top.contains(one)));
    }).length);
    expect(covered).toBe(0);
  });
}

for (const [length, html] of Object.entries(fixtures.dialogs)) {
  test(`a dialog with a ${length} message keeps a margin and its buttons on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await page.setContent(`<style>${stylesheet}</style>${html}`);
    const box = (await page.getByRole("dialog").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 16);
    expect(box.y).toBeGreaterThanOrEqual(16);
    expect(box.y + box.height).toBeLessThanOrEqual(600 - 16);
    await expect(page.getByRole("button")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading")).toBeInViewport({ ratio: 1 });
  });
}

test("application shell lets a block scroll inside its main area", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 800 });
  await page.setContent(`<style>${stylesheet}</style>${fixtures.shell}`);
  const main = page.locator('[data-node-id="shell-hr-main"]');
  // A block that scrolls inside itself, as a wide table or board does.
  await main.evaluate((el) => el.insertAdjacentHTML("beforeend", '<div><div style="overflow-x:auto"><div style="width:1200px;height:20px"></div></div></div>'));
  expect((await main.boundingBox())!.width).toBe(512);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("administration layout reflows with doubled text size on a narrow surface", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 });
  await page.setContent(`<style>${stylesheet}</style><style>html{font-size:200%}</style>${fixtures.light}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Tailwind 4 draws a border in `currentColor`, the text colour, until a class names another.
test("a border that names no colour takes the border token, not the text colour", async ({ page }) => {
  await page.setContent(`<style>${stylesheet}</style>
    <div id="unthemed" class="border" style="color:#1e293b">Unthemed</div>
    <div style="--color-border:#ededed;color:#1e293b"><div id="themed" class="border-b">Themed</div></div>
    <div class="dark"><div id="dark" class="border" style="color:#fafafa">Dark</div></div>
    <div id="named" class="border border-accent" style="color:#1e293b">Named</div>`);
  const color = (id: string) => page.locator(`#${id}`).evaluate(el => getComputedStyle(el).borderBottomColor);
  // The stylesheet's own token, a theme's token on an ancestor, and the dark token.
  expect(await color("unthemed")).toBe("rgb(229, 229, 229)");
  expect(await color("themed")).toBe("rgb(237, 237, 237)");
  expect(await color("dark")).toBe("rgb(38, 38, 38)");
  // A colour the document names still wins.
  expect(await color("named")).toBe("rgb(59, 130, 246)");
});

test("line-table form composition can use the wider content region", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.setContent(`<style>${stylesheet}</style>${fixtures.light}`);
  const form = page.locator("form");
  await form.evaluate(el => el.classList.add("uidl-admin-form-wide"));
  expect((await form.boundingBox())!.width).toBeGreaterThan(672);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

if (fixtures.projected) {
  for (const width of [320, 768, 1440]) {
    test(`external synthetic projection retains bounded grouped fields at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.setContent(`<style>${stylesheet}</style>${fixtures.projected}`);
      const name = await page.getByLabel("Name", { exact: true }).boundingBox();
      const email = await page.getByLabel("Email", { exact: true }).boundingBox();
      expect(name!.width).toBeLessThanOrEqual(672);
      expect(email!.y - (name!.y + name!.height)).toBeGreaterThanOrEqual(16);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await test.info().attach("projected-form", { body: await page.screenshot(), contentType: "image/png" });
    });
  }
}

test("console sidebar stays in view and the list keeps its gutter", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.setContent(`<style>${stylesheet} body { margin: 0 } .uidl-shell-main { min-height: 1400px }</style>${fixtures.console}`);
  const sidebar = page.locator('[data-node-id="shell-ops-sidebar"]');
  const main = (await page.locator('[data-node-id="shell-ops-main"]').boundingBox())!;
  const table = (await page.locator(".uidl-table-section").boundingBox())!;
  expect(table.x - main.x).toBe(24);
  expect(main.x + main.width - (table.x + table.width)).toBe(24);
  // One page of rows offers no page stepper.
  await expect(page.locator(".uidl-pagination-stepper")).toBeHidden();
  await page.evaluate(() => scrollTo(0, 300));
  const side = (await sidebar.boundingBox())!;
  expect(side.y).toBe(0);
  expect(side.height).toBe(600);
  expect(await sidebar.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  // The user's row is at the foot of the window wherever the menu is scrolled, and hides what is under it.
  const user = page.locator('[data-node-id="shell-ops-user-area"]');
  for (const top of [0, 200, 9999]) {
    await sidebar.evaluate((el, y) => { el.scrollTop = y; }, top);
    const row = (await user.boundingBox())!;
    expect(row.y + row.height).toBe(600);
    expect(await user.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    const last = (await page.locator(".uidl-nav-item").last().boundingBox())!;
    if (top === 9999) expect(last.y + last.height).toBeLessThanOrEqual(row.y);
  }
  // Without a user's row the menu keeps the space below its last entry.
  await user.evaluate(el => el.remove());
  expect(await sidebar.evaluate(el => getComputedStyle(el).paddingBottom)).toBe("16px");
});

test("stacked rows keep their open control and skip empty values", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.setContent(`<style>${stylesheet} body { margin: 0 }</style>${fixtures.console}`);
  await expect(page.locator(".uidl-table tbody tr td button").first()).toBeVisible();
  await expect(page.locator("td[data-empty]")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a list beside the sidebar stacks for its own width, not for the window's", async ({ page }) => {
  await page.setContent(`<style>${stylesheet} body { margin: 0 }</style>${fixtures.console}`);
  const layout = () => page.locator(".uidl-table").evaluate(el => getComputedStyle(el).display);
  await page.setViewportSize({ width: 768, height: 900 });
  expect(await layout()).toBe("block");
  expect((await page.locator(".uidl-table tbody tr td button").first().boundingBox())!.width).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1024, height: 900 });
  expect(await layout()).toBe("table");
});

test("a form beside the sidebar on a tablet gives its controls most of the card", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await page.setContent(`<style>${stylesheet} body { margin: 0 }</style>${fixtures.shellUnthemed}`);
  const card = (await page.locator(".uidl-form-card").boundingBox())!;
  expect((await page.getByRole("textbox").boundingBox())!.width).toBeGreaterThan(card.width * 0.5);
});

test("a badge in a column is as wide as its words", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 400 });
  await page.setContent(`<style>${stylesheet}</style>${fixtures.badge}`);
  expect((await page.locator(".uidl-badge").boundingBox())!.width).toBeLessThan(200);
});

test("a form row inside the shell has a fixed label column", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<style>${stylesheet} body { margin: 0 }</style>${fixtures.shellUnthemed}`);
  const label = (await page.locator('[data-node-id="row-name-label"]').boundingBox())!;
  const control = (await page.getByRole("textbox").boundingBox())!;
  expect(control.x - label.x).toBeGreaterThanOrEqual(256);
  expect(control.x - label.x).toBeLessThanOrEqual(288);
});
