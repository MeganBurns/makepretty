// CLAUDE.md §7/§11: zero axe violations (WCAG 2.2 AA rule set).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.ts';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PAGES = ['./', './about.html', './privacy.html', './style-guide.html', './404.html'];

for (const path of PAGES) {
  for (const colorScheme of ['light', 'dark'] as const)
    test(`${path} has no accessibility violations (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });
}

for (const path of PAGES) {
  test(`${path} has no sideways scrolling at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}
