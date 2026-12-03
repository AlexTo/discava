/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { IInstructorProfilePublicViewOutput } from '../schema/index.js';
import { breadcrumbsHtml, siteLayoutHtml, svg } from './helpers/site-chrome.js';
import { escapeHtml, jsonForScript } from './html.js';
import {
  buildHead,
  type PageContext,
  paragraphsHtml,
  type RenderedPage,
} from './page.js';

// lib/initials.ts in the student portal.
const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? [words[0], words[words.length - 1]].map((word) => word?.[0])
      : [words[0]?.[0] ?? '?'];
  return letters.join('').toUpperCase();
};

// lucide's `star`.
const starIcon = svg(
  'size-4 fill-amber-400 text-amber-400',
  '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
);

// components/rating-summary.tsx.
const ratingHtml = (average: number | undefined, count: number): string =>
  count === 0 || average === undefined
    ? '<p class="text-sm text-muted-foreground">No ratings yet</p>'
    : `<p class="flex items-center gap-1 text-sm"><span class="font-semibold">${average.toFixed(1)}</span>${starIcon}<span class="text-muted-foreground">(${count} ${count === 1 ? 'rating' : 'ratings'})</span></p>`;

// components/course-card.tsx with the fields the profile carries: no category,
// duration, price, description, level or language. Without an image a plain
// block of the same 16:9 size stands in, where the app draws the course's
// coloured icon.
const courseCardHtml = (
  context: PageContext,
  course: IInstructorProfilePublicViewOutput['courses'][number],
): string => {
  const image = context.mediaUrl(course.imageKey);
  const thumbnail = image
    ? `<img src="${escapeHtml(image)}" alt="" width="640" height="360" loading="lazy" class="aspect-video w-full object-cover" />`
    : '<div class="flex aspect-video w-full items-center justify-center bg-muted"></div>';
  return `<div class="flex flex-col gap-6 rounded-xl border bg-card py-6 text-card-foreground shadow-sm group relative overflow-hidden pt-0 transition-[translate,border-color,box-shadow] hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0 hover:border-primary/40 hover:shadow-lg">${thumbnail}<div class="@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6"><div class="flex items-center justify-between gap-3"><p class="text-xs font-medium text-primary"></p></div><div class="font-semibold mt-2 leading-snug"><a href="/learn/${encodeURIComponent(course.courseId)}" class="after:absolute after:inset-0">${escapeHtml(course.title)}</a></div>${ratingHtml(course.ratingAverage, course.ratingCount)}<div class="text-sm text-muted-foreground line-clamp-3 leading-6"></div></div><div class="px-6 mt-auto flex items-center justify-between border-t pt-5"><span class="flex items-center gap-1.5 text-sm text-muted-foreground"></span><span class="text-sm font-medium group-hover:underline">Learn more</span></div></div>`;
};

/** An instructor's public profile for crawlers and first paint. */
export const renderProfilePage = (
  context: PageContext,
  profile: IInstructorProfilePublicViewOutput,
): RenderedPage => {
  const handle = profile.handle.toLowerCase();
  const photo = context.mediaUrl(profile.photoKey);
  const description =
    profile.headline ??
    `${profile.displayName} teaches ${profile.courses.length} ${profile.courses.length === 1 ? 'course' : 'courses'} on ${context.brand.name}.`;

  // routes/instructors/$handle.tsx, down to the start of the course list.
  const avatar = `<span class="relative flex size-28 shrink-0 overflow-hidden rounded-full select-none">${
    photo
      ? `<img src="${escapeHtml(photo)}" alt="" class="aspect-square size-full" />`
      : `<span aria-hidden="true" class="flex size-full items-center justify-center rounded-full bg-muted text-3xl text-muted-foreground">${escapeHtml(initialsOf(profile.displayName))}</span>`
  }</span>`;
  const main = `<main class="mx-auto w-full max-w-7xl px-6 py-10 lg:px-8">${breadcrumbsHtml(profile.displayName, 'mb-6')}<header class="flex flex-col items-start gap-6 sm:flex-row">${avatar}<div class="w-full min-w-0 max-w-2xl"><h1 class="text-balance break-words text-3xl font-bold tracking-tight">${escapeHtml(profile.displayName)}</h1>${
    profile.headline
      ? `<p class="mt-2 break-words text-lg text-muted-foreground">${escapeHtml(profile.headline)}</p>`
      : ''
  }${profile.bio ? paragraphsHtml(profile.bio, 'mt-4 whitespace-pre-line leading-7') : ''}</div></header><section class="mt-12" aria-labelledby="instructor-courses"><h2 id="instructor-courses" class="text-xl font-semibold tracking-tight">Courses by ${escapeHtml(profile.displayName)}</h2><div class="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">${profile.courses
    .map((course) => courseCardHtml(context, course))
    .join('')}</div></section></main>`;
  const root = siteLayoutHtml(context, main);

  return {
    head: buildHead(context, {
      title: profile.displayName,
      description,
      path: `/instructors/${handle}`,
      type: 'profile',
      image: photo,
      structuredData: {
        '@context': 'https://schema.org',
        '@type': 'ProfilePage',
        url: `https://${context.host}/instructors/${handle}`,
        mainEntity: {
          '@type': 'Person',
          name: profile.displayName,
          ...(profile.headline && { jobTitle: profile.headline }),
          ...(profile.bio && { description: profile.bio }),
          ...(photo && { image: photo }),
        },
      },
    }),
    root,
    pageData: jsonForScript({ 'instructorProfile.publicView': profile }),
  };
};
