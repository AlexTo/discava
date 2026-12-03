/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { escapeHtml } from '../html.js';
import type { PageContext } from '../page.js';

// The static pages draw what the student portal draws above the fold, with the
// portal's own Tailwind classes, so the page doesn't move when the app takes
// over (FR-012, research.md R-5). Each piece names the portal component it
// copies; the drift test in the student portal fails when the text of one
// changes without the other. The markup has no behaviour: the app replaces it.

const DISCAVA_URL = 'https://alexto.github.io/discava';

// `MAIN_CONTENT_ID` in common-shadcn's skip link.
const MAIN_CONTENT_ID = 'main-content';

/** A lucide icon as the portal draws it: `paths` is the icon's inner markup. */
export const svg = (className: string, paths: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="${className}">${paths}</svg>`;

// lucide's `search` and `chevron-right`.
const searchIcon = svg(
  'pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground',
  '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
);

const chevronIcon = svg('size-4', '<path d="m9 18 6-6-6-6"/>');

// components/site-search.tsx: a real GET form, so it works before the app loads.
const searchHtml = (): string =>
  `<form role="search" action="/search" method="get" class="relative w-full max-w-xl">${searchIcon}<input type="search" name="query" aria-label="Search courses" placeholder="What do you want to learn?" autocomplete="off" class="h-10 w-full min-w-0 rounded-full border border-input bg-muted/40 py-1 pr-3 pl-10 text-base shadow-xs outline-none placeholder:text-muted-foreground md:text-sm dark:bg-input/30" /></form>`;

// components/site-layout.tsx, as a visitor who isn't signed in sees it. A
// signed-in visitor gets My Learning, the bell and the user menu in place of
// "Sign in" once the app loads: the page can't know who is looking, and the
// right-hand end is the only part that changes.
const topBarHtml = (context: PageContext): string => {
  const { brand } = context;
  return `<header class="sticky top-0 z-50 flex h-16 items-center justify-between gap-4 border-b bg-background/90 px-6 backdrop-blur lg:px-8"><a href="/" class="flex shrink-0 items-center gap-2"><img height="40" alt="${escapeHtml(`${brand.name} logo`)}" class="h-10 w-auto max-w-40 shrink object-contain" src="${escapeHtml(brand.logoUrl)}" />${
    brand.showNameBesideLogo
      ? `<span class="hidden text-sm font-semibold sm:inline">${escapeHtml(brand.name)}</span>`
      : ''
  }</a><div class="flex min-w-0 flex-1 justify-center">${searchHtml()}</div><a href="/signin" class="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium whitespace-nowrap text-primary-foreground">Sign in</a></header>`;
};

const footerHtml = (): string =>
  `<footer class="border-t px-6 py-4 text-center text-xs text-muted-foreground lg:px-8">Powered by <a href="${DISCAVA_URL}" target="_blank" rel="noopener noreferrer" class="font-medium underline-offset-4 hover:underline">Discava</a></footer>`;

/** The portal's layout around a page's `<main>`: top bar above it, footer below. */
export const siteLayoutHtml = (context: PageContext, main: string): string =>
  `<div class="flex min-h-screen flex-col">${topBarHtml(context)}<div id="${MAIN_CONTENT_ID}" tabindex="-1" class="flex flex-1 flex-col focus-visible:outline-none">${main}</div>${footerHtml()}</div>`;

/** components/page-breadcrumbs.tsx: Home, then the page itself as the last crumb. */
export const breadcrumbsHtml = (label: string, className: string): string =>
  `<nav aria-label="breadcrumb" class="${className}"><ol class="flex flex-wrap items-center gap-1.5 text-sm break-words text-muted-foreground sm:gap-2.5"><li class="inline-flex min-w-0 max-w-full items-center gap-1.5"><a href="/" class="min-w-0 [overflow-wrap:anywhere] transition-colors hover:text-foreground">Home</a></li><li role="presentation" aria-hidden="true" class="[&>svg]:size-3.5">${chevronIcon}</li><li class="inline-flex min-w-0 max-w-full items-center gap-1.5"><span role="link" aria-disabled="true" aria-current="page" class="min-w-0 [overflow-wrap:anywhere] font-normal text-foreground truncate">${escapeHtml(label)}</span></li></ol></nav>`;
