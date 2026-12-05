/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { Locator, Page } from '@playwright/test';
import { screenshot } from './screenshots.js';
import { expect } from './test.js';
import { PHONE } from './viewport.js';

// Holds the requests matching `pattern` until the returned function is called,
// so a button's pending state can be looked at. Returns the release.
export const holdRequests = async (page: Page, pattern: string) => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const handler = async (route: import('@playwright/test').Route) => {
    await gate;
    await route.continue();
  };
  await page.route(pattern, handler);
  return async () => {
    open();
    await page.unroute(pattern, handler);
  };
};

// A button whose action is running keeps keyboard focus (it is a
// `PendingButton`, never `disabled`). Asserts that, then takes a screenshot at
// 1440px and at 375px with focus still on it, and restores the viewport.
export const expectPendingKeepsFocus = async (
  page: Page,
  pending: Locator,
  name: string,
) => {
  await expect(pending).toBeVisible();
  const original = page.viewportSize();
  for (const size of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(size);
    await expect(pending).toBeFocused();
    await expect(pending).toHaveAttribute('aria-disabled', 'true');
    // Not `toBeEnabled()`: Playwright counts `aria-disabled` as disabled.
    await expect(pending).toHaveJSProperty('disabled', false);
    await pending.scrollIntoViewIfNeeded();
    await screenshot(page, `${name} at ${size.width}px`);
  }
  if (original) {
    await page.setViewportSize(original);
  }
};
