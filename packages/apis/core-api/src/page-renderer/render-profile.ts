/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { IInstructorProfilePublicViewOutput } from '../schema/index.js';
import { breadcrumbsHtml, siteLayoutHtml } from './helpers/site-chrome.js';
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
  }${profile.bio ? paragraphsHtml(profile.bio, 'mt-4 whitespace-pre-line leading-7') : ''}</div></header><section class="mt-12"><h2 class="text-xl font-semibold tracking-tight">Courses by ${escapeHtml(profile.displayName)}</h2><ul class="mt-6 space-y-2">${profile.courses
    .map(
      (course) =>
        `<li><a href="/learn/${encodeURIComponent(course.courseId)}" class="font-medium underline-offset-4 hover:underline">${escapeHtml(course.title)}</a></li>`,
    )
    .join('')}</ul></section></main>`;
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
