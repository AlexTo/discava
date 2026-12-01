/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  LANGUAGE_LABELS,
  LEVEL_LABELS,
} from '@discava/common-web-utils/catalogue-labels';
import { formatPrice, refundTerms } from '@discava/common-web-utils/price';
import type {
  IPublicReview,
  IPublicViewCourseOutput,
  IReviewSummaryOutput,
} from '../schema/index.js';
import { breadcrumbsHtml, siteLayoutHtml } from './helpers/site-chrome.js';
import { escapeHtml, jsonForScript } from './html.js';
import {
  buildHead,
  type PageContext,
  paragraphsHtml,
  type RenderedPage,
} from './page.js';

export interface CourseRenderInput {
  course: IPublicViewCourseOutput;
  summary: IReviewSummaryOutput;
  reviews: { items: IPublicReview[]; cursor: string | null };
}

const list = (items: string[], className: string): string =>
  `<ul class="${className}">${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('')}</ul>`;

const count = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

// The preview's length as the course page shows it.
const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

const NO_DESCRIPTION = "The instructor hasn't described this course yet.";

const stars = (rating: number): string => `${rating} out of 5`;

const structuredData = (
  context: PageContext,
  { course, summary }: CourseRenderInput,
  image: string | undefined,
) => ({
  '@context': 'https://schema.org',
  '@type': 'Course',
  name: course.title,
  ...(course.description && { description: course.description }),
  url: `https://${context.host}/learn/${course.courseId}`,
  ...(image && { image }),
  provider: { '@type': 'Organization', name: context.brand.name },
  ...(course.instructors.length > 0 && {
    instructor: course.instructors.map((instructor) => ({
      '@type': 'Person',
      name: instructor.displayName,
      url: `https://${context.host}/instructors/${instructor.handle.toLowerCase()}`,
    })),
  }),
  ...(course.language && { inLanguage: course.language }),
  ...(summary.count >= 1 &&
    summary.average !== undefined && {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: summary.average,
        ratingCount: summary.count,
        bestRating: 5,
        worstRating: 1,
      },
    }),
});

/** A published course's landing page for crawlers and first paint. */
export const renderCoursePage = (
  context: PageContext,
  input: CourseRenderInput,
): RenderedPage => {
  const { course, summary, reviews } = input;
  const image = context.mediaUrl(course.imageKey);
  const description =
    course.description ??
    course.learningOutcomes[0] ??
    `${course.title}, a course on ${context.brand.name}.`;

  const lessonCount = course.modules.reduce(
    (total, module) => total + module.lessons.length,
    0,
  );
  const facts = [
    course.level && {
      label: 'Level',
      value: LEVEL_LABELS[course.level] ?? course.level,
    },
    course.language && {
      label: 'Language',
      value: LANGUAGE_LABELS[course.language] ?? course.language,
    },
    course.durationHours !== undefined && {
      label: 'Estimated time',
      value: `${course.durationHours} ${course.durationHours === 1 ? 'hour' : 'hours'}`,
    },
  ].filter((fact): fact is { label: string; value: string } => !!fact);

  const sections = [
    course.learningOutcomes.length > 0
      ? `<section id="outcomes" class="scroll-mt-32"><h2 class="text-xl font-semibold">What you'll learn</h2>${list(
          course.learningOutcomes,
          'mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2',
        )}</section>`
      : '',
    `<section id="about" class="scroll-mt-32"><h2 class="text-xl font-semibold">About this course</h2>${
      course.description
        ? paragraphsHtml(
            course.description,
            'mt-3 max-w-3xl leading-7 text-muted-foreground',
          )
        : `<p class="mt-3 max-w-3xl leading-7 text-muted-foreground">${NO_DESCRIPTION}</p>`
    }</section>`,
    course.requirements.length > 0
      ? `<section id="requirements" class="scroll-mt-32"><h2 class="text-xl font-semibold">Requirements</h2>${list(
          course.requirements,
          'mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground',
        )}</section>`
      : '',
    `<section id="modules" class="scroll-mt-32 space-y-4"><h2 class="text-xl font-semibold">Modules</h2><ol class="space-y-3">${course.modules
      .map(
        (module) =>
          `<li><span class="font-semibold">${escapeHtml(module.title)}</span><ol>${module.lessons
            .map((lesson) =>
              lesson.freePreview
                ? `<li class="text-sm"><a href="/learn/${escapeHtml(course.courseId)}/preview/${escapeHtml(lesson.lessonId)}">${escapeHtml(lesson.title)}</a> <span>Free preview</span></li>`
                : `<li class="text-sm">${escapeHtml(lesson.title)}</li>`,
            )
            .join('')}</ol></li>`,
      )
      .join('')}</ol></section>`,
    course.instructors.length > 0
      ? `<section id="instructors" class="scroll-mt-32 space-y-4"><h2 class="text-xl font-semibold">Instructors</h2><div class="grid gap-4 sm:grid-cols-2">${course.instructors
          .map((instructor) => {
            const photo = context.mediaUrl(instructor.photoKey);
            return `<div>${photo ? `<img src="${escapeHtml(photo)}" alt="" class="size-16 rounded-full" />` : ''}<h3 class="font-semibold">${escapeHtml(instructor.displayName)}</h3>${
              instructor.headline
                ? `<p class="mt-1 text-sm text-muted-foreground">${escapeHtml(instructor.headline)}</p>`
                : ''
            }<a href="/instructors/${encodeURIComponent(instructor.handle.toLowerCase())}" class="mt-2 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">View profile</a></div>`;
          })
          .join('')}</div></section>`
      : '',
    `<section id="reviews" class="scroll-mt-32 space-y-4"><h2 class="text-xl font-semibold">Reviews</h2>${
      summary.count >= 1 && summary.average !== undefined
        ? `<p class="text-sm">${summary.average} out of 5 from ${summary.count} ${summary.count === 1 ? 'rating' : 'ratings'}</p>`
        : '<p class="text-sm text-muted-foreground">No ratings yet</p>'
    }<ul class="space-y-4">${reviews.items
      .map(
        (review) =>
          `<li><p class="font-semibold">${escapeHtml(review.reviewerName)}</p><p class="text-sm">${stars(review.rating)}</p>${
            review.text
              ? `<p class="text-sm text-muted-foreground">${escapeHtml(review.text)}</p>`
              : ''
          }${
            review.response
              ? `<div class="ml-4 border-l-2 pl-4 text-sm"><p class="font-medium">Response from ${escapeHtml(review.response.byName)}</p><p class="mt-1 text-muted-foreground">${escapeHtml(review.response.text)}</p></div>`
              : ''
          }</li>`,
      )
      .join('')}</ul></section>`,
  ];

  const href = `/learn/${encodeURIComponent(course.courseId)}`;
  const tabs = [
    ...(course.learningOutcomes.length > 0
      ? [['outcomes', "What you'll learn"]]
      : []),
    ['about', 'About'],
    ...(course.requirements.length > 0
      ? [['requirements', 'Requirements']]
      : []),
    ['modules', 'Modules'],
    ...(course.instructors.length > 0 ? [['instructors', 'Instructors']] : []),
    ['reviews', 'Reviews'],
  ];

  // routes/learn/$courseId/-components/course-page.tsx and enrolment-actions.tsx,
  // for a visitor who isn't signed in. The button is drawn, not wired: the app
  // replaces it within moments.
  const priced = course.priceAmount > 0;
  const enrol = `<p class="text-lg font-semibold">${escapeHtml(formatPrice(course.priceAmount, course.priceCurrency))}</p>${
    priced &&
    course.refundWindowDays !== undefined &&
    course.refundProgressLimitPercent !== undefined
      ? `<p class="text-sm text-muted-foreground">${escapeHtml(refundTerms(course.refundWindowDays, course.refundProgressLimitPercent))}</p>`
      : ''
  }<button type="button" aria-disabled="true" class="inline-flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-6 text-sm font-medium whitespace-nowrap text-primary-foreground">${priced ? 'Sign in to buy' : 'Enrol now'}</button>`;

  // The image is the course's own; without one a plain block of the same size
  // stands in, where the app draws its coloured icon.
  const picture = image
    ? `<img src="${escapeHtml(image)}" alt="" width="640" height="360" class="aspect-video w-full object-cover rounded-xl shadow-sm" />`
    : '<div class="flex aspect-video w-full items-center justify-center bg-gradient-to-br rounded-xl shadow-sm from-muted to-muted/30"></div>';
  const media = course.preview
    ? `<div class="space-y-2"><div class="relative">${picture}<div class="absolute inset-0 flex items-center justify-center rounded-xl bg-black/30"><span class="inline-flex h-9 shrink-0 items-center justify-center rounded-md bg-secondary px-4 py-2 text-sm font-medium whitespace-nowrap text-secondary-foreground">Play preview</span></div></div><p class="text-sm text-muted-foreground">Preview this course · ${clock(course.preview.durationSeconds)}</p></div>`
    : picture;

  const factCard = (value: string, note: string) =>
    `<div class="px-5 py-4"><p class="font-semibold">${escapeHtml(value)}</p><p class="mt-1 text-sm text-muted-foreground">${escapeHtml(note)}</p></div>`;
  const moduleCount = count(course.modules.length, 'module', 'modules');
  const keyFacts = `<div class="flex flex-col gap-6 rounded-xl border bg-card text-card-foreground mt-8 py-0 shadow-sm"><div class="grid divide-y p-0 sm:grid-cols-2 sm:divide-x sm:divide-y-0"><a href="${href}#modules" class="px-5 py-4 transition-colors hover:bg-muted/40"><p class="font-semibold underline-offset-4 hover:underline">${moduleCount}</p><p class="mt-1 text-sm text-muted-foreground">Work through them in order, at your own pace.</p></a>${factCard(
    count(lessonCount, 'lesson', 'lessons'),
    `Across ${moduleCount}.`,
  )}${facts.map(({ label, value }) => factCard(value, label)).join('')}</div></div>`;

  const main = `<main class="w-full"><section class="border-b bg-muted/40"><div class="mx-auto w-full max-w-7xl px-6 py-10 lg:px-8">${breadcrumbsHtml(course.title, 'mb-6')}<div class="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[minmax(0,1fr)_20rem] md:items-start"><div class="min-w-0"><h1 class="text-balance [overflow-wrap:anywhere] text-3xl font-bold tracking-tight sm:text-4xl">${escapeHtml(course.title)}</h1><div class="mt-6 max-w-sm space-y-3">${enrol}</div></div>${media}</div>${keyFacts}</div></section><nav aria-label="Course sections" class="sticky top-16 z-40 border-b bg-background/95 backdrop-blur"><div class="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-6 lg:px-8">${tabs
    .map(
      ([id, label]) =>
        `<a href="${href}#${id}" class="shrink-0 whitespace-nowrap border-b-2 border-transparent px-3 py-3 text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground">${escapeHtml(label as string)}</a>`,
    )
    .join(
      '',
    )}</div></nav><div class="mx-auto max-w-7xl px-6 py-10 lg:px-8"><div class="max-w-4xl space-y-12">${sections.join('')}</div></div></main>`;
  const root = siteLayoutHtml(context, main);

  return {
    head: buildHead(context, {
      title: course.title,
      description,
      path: `/learn/${course.courseId}`,
      type: 'website',
      image,
      structuredData: structuredData(context, input, image),
    }),
    root,
    pageData: jsonForScript({
      'course.publicView': course,
      'review.summary': summary,
      'review.list': reviews,
    }),
  };
};
