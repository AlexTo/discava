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
import { breadcrumbsHtml, siteLayoutHtml, svg } from './helpers/site-chrome.js';
import { escapeHtml, jsonForScript } from './html.js';
import { buildHead, type PageContext, type RenderedPage } from './page.js';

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

// lucide's `check`, `chevron-down`, `file-text` and `clipboard-list`.
const checkIcon = svg(
  'mt-0.5 size-4 shrink-0 text-primary',
  '<path d="M20 6 9 17l-5-5"/>',
);
const chevronDown = (open: boolean) =>
  svg(
    `ml-auto size-4 shrink-0 text-muted-foreground transition-transform${open ? ' rotate-180' : ''}`,
    '<path d="m6 9 6 6 6-6"/>',
  );
const lessonIcon = svg(
  'mt-0.5 size-4 shrink-0 text-muted-foreground',
  '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
);
const assignmentIcon = svg(
  'mt-0.5 size-4 shrink-0 text-muted-foreground',
  '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
);

// common-shadcn's `Badge variant="secondary"`.
const BADGE_CLASS =
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap bg-secondary text-secondary-foreground';

// A module card from course-page.tsx. The app opens the first module and
// closes the rest; a closed module keeps its lessons here, hidden, so a crawler
// still reads the whole curriculum. The button is drawn, not wired.
const moduleHtml = (
  courseId: string,
  module: IPublicViewCourseOutput['modules'][number],
  index: number,
): string => {
  const open = index === 0;
  const lessons =
    module.lessons.length === 0
      ? '<p class="px-4 py-3 text-sm text-muted-foreground sm:px-5">No lessons yet.</p>'
      : `<ol>${module.lessons
          .map((lesson) => {
            const title = lesson.freePreview
              ? `<a href="/learn/${encodeURIComponent(courseId)}/preview/${encodeURIComponent(lesson.lessonId)}" class="min-w-0 break-words text-sm underline-offset-4 hover:underline">${escapeHtml(lesson.title)}</a>`
              : `<span class="min-w-0 break-words text-sm">${escapeHtml(lesson.title)}</span>`;
            return `<li class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2.5 last:border-b-0 sm:px-5"><span class="flex min-w-0 basis-full items-start gap-3 sm:basis-auto">${
              lesson.kind === 'assignment' ? assignmentIcon : lessonIcon
            }${title}</span>${
              lesson.freePreview
                ? `<span class="${BADGE_CLASS}">Free preview</span>`
                : ''
            }${
              lesson.kind === 'assignment'
                ? '<span class="text-xs text-muted-foreground">Assignment</span>'
                : ''
            }</li>`;
          })
          .join('')}</ol>`;
  return `<div class="flex flex-col rounded-xl border bg-card text-card-foreground shadow-sm gap-0 overflow-hidden py-0"><button type="button" aria-expanded="${open}" class="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-muted/40 sm:px-5"><span class="flex min-w-0 flex-col"><span class="font-semibold [overflow-wrap:anywhere]">${escapeHtml(module.title)}</span><span class="text-sm text-muted-foreground">Module ${index + 1} &middot; ${count(module.lessons.length, 'lesson', 'lessons')}</span></span>${chevronDown(open)}</button><div class="border-t p-0"${open ? '' : ' hidden'}>${lessons}</div></div>`;
};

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

  // The sections from course-page.tsx down to the curriculum, as the app first
  // draws them: they can show in the first screen when the header is short.
  const sections = [
    course.learningOutcomes.length > 0
      ? `<section id="outcomes" class="focus:outline-none scroll-mt-32"><h2 class="text-xl font-semibold">What you'll learn</h2><ul class="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">${course.learningOutcomes
          .map(
            (outcome) =>
              `<li class="flex items-start gap-3 text-sm">${checkIcon}<span>${escapeHtml(outcome)}</span></li>`,
          )
          .join('')}</ul></section>`
      : '',
    // One paragraph, as the app shows it: its line breaks collapse there too.
    `<section id="about" class="focus:outline-none scroll-mt-32"><h2 class="text-xl font-semibold">About this course</h2><p class="mt-3 max-w-3xl leading-7 text-muted-foreground [overflow-wrap:anywhere]">${escapeHtml(course.description || NO_DESCRIPTION)}</p></section>`,
    course.requirements.length > 0
      ? `<section id="requirements" class="focus:outline-none scroll-mt-32"><h2 class="text-xl font-semibold">Requirements</h2>${list(
          course.requirements,
          'mt-3 list-disc space-y-2 pl-5 text-sm text-muted-foreground',
        )}</section>`
      : '',
    `<section id="modules" class="focus:outline-none scroll-mt-32 space-y-4"><h2 class="text-xl font-semibold">${
      course.modules.length === 1
        ? 'There is 1 module in this course'
        : `There are ${course.modules.length} modules in this course`
    }</h2><div class="space-y-3">${course.modules
      .map((module, index) => moduleHtml(course.courseId, module, index))
      .join('')}</div>${
      course.modules.length === 0
        ? `<span class="${BADGE_CLASS}">Content is on its way</span>`
        : ''
    }</section>`,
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
    : '<div class="flex aspect-video w-full items-center justify-center bg-muted rounded-xl shadow-sm"></div>';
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
