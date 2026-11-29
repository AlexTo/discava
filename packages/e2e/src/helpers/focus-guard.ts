/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { type BrowserContext, test as base } from '@playwright/test';

// Annotation type a scenario uses to opt out of a known case, with the issue
// that tracks it as the description: { type: KNOWN_FOCUS_LOSS, description: '#1310' }.
export const KNOWN_FOCUS_LOSS = 'known-focus-loss';

type FocusLoss = { action: string; element: string; url: string };

const REPORT = '__discavaFocusLoss';

// Runs in every page. After a key press or a click on something focusable,
// once the DOM has settled, focus must not be on <body>. Not counted: focus
// already on <body> when the key was pressed, clicks on the page background,
// and anything that navigated (the RouteAnnouncer moves focus then).
const installFocusWatcher = (report: string) => {
  const FOCUSABLE =
    'a[href],button,input,select,textarea,summary,[tabindex],[role=button],[role=menuitem],[role=tab],[role=checkbox],[role=switch],[role=option]';
  const KEYS = new Set(['Enter', ' ', 'Escape', 'Delete', 'Backspace']);
  const describe = (element: Element) => {
    const label = (
      element.getAttribute('aria-label') ??
      element.textContent ??
      ''
    )
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 40);
    const id = element.id ? `#${element.id}` : '';
    return `<${element.tagName.toLowerCase()}${id}> "${label}"`;
  };
  const onBody = () =>
    !document.activeElement ||
    document.activeElement === document.body ||
    document.activeElement === document.documentElement;
  let token = 0;
  const watch = (action: string, element: Element) => {
    const mine = ++token;
    const url = location.href;
    const description = describe(element);
    const check = () => {
      if (mine !== token || location.href !== url || !onBody()) {
        return;
      }
      (window as unknown as Record<string, (loss: unknown) => void>)[report]?.({
        action,
        element: description,
        url,
      });
      token++;
    };
    // Settled: the DOM has been quiet for a moment and nothing is animating
    // (a closing dialog hands focus back only when its exit animation ends).
    // A request still running counts as settled once the page stops changing.
    const QUIET = 400;
    const LIMIT = 5000;
    const started = performance.now();
    let timer = 0;
    const observer = new MutationObserver(() => arm());
    const arm = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (
          document.getAnimations().some((a) => a.playState === 'running') &&
          performance.now() - started < LIMIT
        ) {
          arm();
          return;
        }
        observer.disconnect();
        check();
      }, QUIET);
    };
    observer.observe(document, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    arm();
  };
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const focusable = target?.closest(FOCUSABLE);
      if (focusable && focusable !== document.body) {
        watch('click', focusable);
      }
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      const active = document.activeElement;
      if (KEYS.has(event.key) && active && !onBody()) {
        watch(`key ${event.key === ' ' ? 'Space' : event.key}`, active);
      }
    },
    true,
  );
};

// Every scenario's tests get this automatically (merged into the exported
// `test` of test.ts): after each one, no action may have left
// focus on <body>. Only what the scenario did counts. Contexts made with
// `browser.newContext()` are watched too.
export const test = base.extend<{ focusGuard: void }>({
  focusGuard: [
    async ({ browser, context }, use, testInfo) => {
      const losses: FocusLoss[] = [];
      const watched = async (watchedContext: BrowserContext) => {
        await watchedContext.exposeFunction(REPORT, (loss: FocusLoss) => {
          losses.push(loss);
        });
        await watchedContext.addInitScript(installFocusWatcher, REPORT);
      };
      await watched(context);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const created = await newContext(options);
        await watched(created);
        return created;
      };
      await use();
      browser.newContext = newContext;
      if (testInfo.status !== testInfo.expectedStatus) {
        return;
      }
      const known = testInfo.annotations.filter(
        (annotation) => annotation.type === KNOWN_FOCUS_LOSS,
      );
      for (const annotation of known) {
        if (!/#\d+/.test(annotation.description ?? '')) {
          throw new Error(
            `The ${KNOWN_FOCUS_LOSS} annotation must name its issue, e.g. { type: '${KNOWN_FOCUS_LOSS}', description: '#1310' }`,
          );
        }
      }
      if (known.length > 0 || losses.length === 0) {
        return;
      }
      const lines = [
        ...new Set(
          losses.map(
            (loss) => `${loss.action} on ${loss.element} at ${loss.url}`,
          ),
        ),
      ];
      throw new Error(
        `The scenario left focus on <body> after:\n${lines.map((line) => `  - ${line}`).join('\n')}\nMove focus somewhere sensible, or annotate the scenario with { type: '${KNOWN_FOCUS_LOSS}', description: '#<issue>' } while it is tracked.`,
      );
    },
    { auto: true },
  ],
});
