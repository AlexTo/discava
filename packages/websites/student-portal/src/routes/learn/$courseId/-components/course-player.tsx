/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { ResponsivePanel } from '@discava/common-shadcn/components/responsive-panel';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Card, CardContent } from '@discava/common-shadcn/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@discava/common-shadcn/components/ui/collapsible';
import { Progress } from '@discava/common-shadcn/components/ui/progress';
import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { cn } from '@discava/common-shadcn/lib/utils';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { Link } from '@tanstack/react-router';
import {
  ChevronDown,
  Circle,
  CircleCheck,
  ClipboardList,
  Lock,
  Search,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  type Crumb,
  PageBreadcrumbs,
} from '../../../../components/page-breadcrumbs';
import { PageContainer } from '../../../../components/page-container';
import {
  type CoursePlayer,
  errorCode,
  lessonDueAt,
  type PlayerCourse,
  type PlayerModule,
  useCoursePlayer,
} from '../../../../hooks/use-course-player';

import { ReviewerBanner } from './reviewer-banner';
import { TranscriptSearchBox } from './transcript-search-box';

export type { CoursePlayer };

const HEADING_ROW_CLASS = 'mt-5 flex flex-wrap items-end justify-between gap-4';
// RouteAnnouncer adds the two outline classes when it focuses the h1. React
// rewrites the whole class attribute when the loading h1 becomes the title,
// so both states list them, or the focused title would get a focus ring.
const NO_RING_CLASS = 'outline-none focus-visible:outline-none';
const HEADING_CLASS = `text-balance min-w-0 break-words text-2xl font-bold tracking-tight sm:text-3xl ${NO_RING_CLASS}`;

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

// Why the course can't be shown, with a way on.
export function Unavailable({
  courseId,
  error,
  onRetry,
}: {
  courseId: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const code = errorCode(error);
  if (code === 'FORBIDDEN') {
    return (
      <main className="mx-auto w-full max-w-3xl px-6 py-24 text-center lg:px-8">
        <Lock className="mx-auto size-8 text-muted-foreground" />
        <h1 className="text-balance mt-4 text-xl font-semibold">
          Enrol to start learning
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This course's lessons are for enrolled students.
        </p>
        <Button className="mt-6" asChild>
          <Link to="/learn/$courseId" params={{ courseId }}>
            View the course
          </Link>
        </Button>
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-24 text-center lg:px-8">
      {/* An over-long course id is refused with BAD_REQUEST: it can't exist. */}
      {code === 'NOT_FOUND' || code === 'BAD_REQUEST' ? (
        <>
          <Search className="mx-auto size-8 text-muted-foreground" />
          <h1 className="text-balance mt-4 text-xl font-semibold">
            Course not found
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This course doesn't exist, or may no longer be available.
          </p>
        </>
      ) : (
        <div className="text-left">
          {/* The h1 RouteAnnouncer focuses; the alert has none of its own. */}
          <h1 className="sr-only">Course</h1>
          <ErrorAlert
            type="error"
            header="Couldn't load this course"
            onRetry={onRetry}
          >
            {apiErrorMessage(error)}
          </ErrorAlert>
        </div>
      )}
      <Button className="mt-6" asChild>
        <Link to="/courses" search={{}}>
          Browse courses
        </Link>
      </Button>
    </main>
  );
}

/**
 * "Completed ✓", with how many items were added since, e.g. "Completed ✓ ·
 * 2 new items". Completion is permanent, so new content is shown as new rather
 * than undoing it.
 */
export function CompletedWithNew({ count: n }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
        Completed <CircleCheck className="size-3.5" aria-hidden="true" />
      </span>
      {n > 0 ? <span>· {count(n, 'new item', 'new items')}</span> : null}
    </span>
  );
}

// The course's modules and lessons, each lesson ticked once complete. Every
// module starts open (which are closed is the layout's state, so it survives
// the panel remounting between lessons); the current lesson is highlighted.
function CourseOutline({
  courseId,
  modules,
  activeLessonId,
  isLessonComplete,
  newItemCount,
  closedModuleIds,
  toggle,
}: {
  courseId: string;
  modules: PlayerModule[];
  activeLessonId?: string;
  closedModuleIds: Set<string>;
  toggle: (moduleId: string) => void;
  isLessonComplete: CoursePlayer['isLessonComplete'];
  newItemCount: CoursePlayer['newItemCount'];
}) {
  return (
    <nav aria-label="Course outline" className="space-y-3">
      {modules.map((module, moduleIndex) => {
        // A lesson with no items has nothing to complete, so it isn't counted
        // (the same rule as allDone).
        const countable = module.lessons.filter(
          (lesson) => lesson.contentItems.length > 0,
        );
        const done = countable.filter(isLessonComplete).length;
        const open = !closedModuleIds.has(module.moduleId);
        return (
          <Collapsible
            key={module.moduleId}
            asChild
            open={open}
            onOpenChange={() => toggle(module.moduleId)}
          >
            <Card className="gap-0 overflow-hidden py-0">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/40"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">
                    {moduleIndex + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {module.title}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {done}/{countable.length} lessons complete
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform',
                      open && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent asChild>
                <CardContent className="border-t p-0">
                  {module.lessons.map((lesson) => {
                    const active = lesson.lessonId === activeLessonId;
                    const complete = isLessonComplete(lesson);
                    const dueAt = lessonDueAt(lesson);
                    return (
                      <Link
                        key={lesson.lessonId}
                        to="/learn/$courseId/lesson/$lessonId"
                        params={{ courseId, lessonId: lesson.lessonId }}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex w-full items-center gap-3 border-b px-4 py-2.5 text-left last:border-b-0 sm:pl-5',
                          active ? 'bg-primary/5' : 'hover:bg-muted/40',
                        )}
                      >
                        {complete ? (
                          <CircleCheck
                            className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                            aria-label="Complete"
                          />
                        ) : (
                          <Circle
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              'block truncate text-sm',
                              active
                                ? 'font-medium text-foreground'
                                : 'text-foreground/90',
                            )}
                          >
                            {lesson.title}
                          </span>
                          {lesson.kind === 'assignment' ? (
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <ClipboardList
                                className="size-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              Assignment
                              {dueAt ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    Due {new Date(dueAt).toLocaleString()}
                                  </span>
                                </>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                        {newItemCount(lesson) > 0 ? (
                          <span className="shrink-0 text-xs font-medium text-primary">
                            {newItemCount(lesson)} new
                          </span>
                        ) : (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {count(lesson.contentItems.length, 'item', 'items')}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        );
      })}
    </nav>
  );
}

/**
 * The frame of a course's home and lesson pages for an enrolled student: the
 * course's title and progress over its outline, beside `children(player)`.
 * Shows instead why the course can't be opened: not enrolled, not found, or
 * an error.
 */
export function CoursePlayerLayout({
  courseId,
  activeLessonId,
  crumb,
  query,
  titleParts,
  children,
}: {
  courseId: string;
  activeLessonId?: string;
  // The last crumb of a page that isn't a lesson, such as "Search".
  crumb?: string;
  // The transcript search box's text, on the results page.
  query?: string;
  /** The page's title parts once the course is known, else the fallback. */
  titleParts: (course: PlayerCourse | undefined) => string[];
  children: (player: CoursePlayer) => ReactNode;
}) {
  const player = useCoursePlayer(courseId);
  const { course, enrolment } = player;
  usePageTitle(...titleParts(course));
  const [closedModuleIds, setClosedModuleIds] = useState<Set<string>>(
    new Set(),
  );
  const toggle = (moduleId: string) =>
    setClosedModuleIds((current) => {
      const next = new Set(current);
      if (!next.delete(moduleId)) {
        next.add(moduleId);
      }
      return next;
    });

  if (player.isPending) {
    // The same element tree as the loaded page down to the h1, so the h1
    // RouteAnnouncer focused keeps its focus when the course arrives (it only
    // looks again for a few seconds after navigation). Until then the h1 is
    // visually hidden and the page looks as it always did while loading.
    return (
      <PageContainer>
        {null}
        <div>
          <h1 className={`sr-only ${NO_RING_CLASS}`}>Course</h1>
        </div>
        <div
          className="flex items-center justify-center gap-3 py-24 text-sm text-muted-foreground"
          role="status"
        >
          <Spinner role="presentation" aria-hidden="true" />
          Loading…
        </div>
      </PageContainer>
    );
  }
  if (!course) {
    return (
      <Unavailable
        courseId={courseId}
        error={player.error}
        onRetry={player.retry}
      />
    );
  }

  // A lesson the course no longer lists ends the trail at the course.
  const activeLesson = course.modules
    .flatMap((module) => module.lessons)
    .find((lesson) => lesson.lessonId === activeLessonId);
  const crumbs: Crumb[] = [
    { label: 'My Learning', link: { to: '/my-learning' } },
    {
      label: course.title,
      link: { to: '/learn/$courseId/home', params: { courseId } },
    },
    ...(activeLesson ? [{ label: activeLesson.title }] : []),
    ...(crumb ? [{ label: crumb }] : []),
  ];

  return (
    <PageContainer>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <PageBreadcrumbs crumbs={crumbs} className="min-w-0" />
        {/* Archived (and taken-down) courses have no public landing page. */}
        {course.status === 'archived' ? null : (
          <Link
            to="/learn/$courseId"
            params={{ courseId }}
            className="inline-flex min-h-6 shrink-0 items-center text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Course page
          </Link>
        )}
      </div>

      <div className={HEADING_ROW_CLASS}>
        <h1 className={HEADING_CLASS}>{course.title}</h1>
        {enrolment ? (
          <div className="w-full max-w-56 space-y-1.5">
            <p className="text-right text-xs text-muted-foreground tabular-nums">
              {enrolment.status === 'completed' ? (
                <CompletedWithNew count={player.newItemIds.size} />
              ) : (
                `${enrolment.progressPercent}% complete`
              )}
            </p>
            <Progress
              value={enrolment.progressPercent}
              aria-label="Course progress"
            />
          </div>
        ) : null}
      </div>

      {enrolment || player.reviewer ? (
        <div className="mt-4">
          <TranscriptSearchBox courseId={courseId} query={query} />
        </div>
      ) : null}

      {player.reviewer ? (
        <div className="mt-6">
          <ReviewerBanner />
        </div>
      ) : null}

      {course.status === 'archived' ? (
        <div className="mt-6">
          <ErrorAlert header="This course is archived">
            You can still review it, but nothing in it can be completed now.
          </ErrorAlert>
        </div>
      ) : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <aside className="min-w-0 lg:sticky lg:top-20 lg:h-fit">
          <ResponsivePanel
            // A new lesson closes the panel again on a phone.
            key={activeLessonId}
            label="Course outline"
            summary={
              activeLesson
                ? activeLesson.title
                : count(
                    course.modules.reduce(
                      (total, module) => total + module.lessons.length,
                      0,
                    ),
                    'lesson',
                    'lessons',
                  )
            }
          >
            <CourseOutline
              courseId={courseId}
              modules={course.modules}
              activeLessonId={activeLessonId}
              isLessonComplete={player.isLessonComplete}
              newItemCount={player.newItemCount}
              closedModuleIds={closedModuleIds}
              toggle={toggle}
            />
          </ResponsivePanel>
        </aside>
        <section className="min-w-0">{children(player)}</section>
      </div>
    </PageContainer>
  );
}
