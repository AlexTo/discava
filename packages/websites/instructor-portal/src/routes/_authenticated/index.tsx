/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@discava/common-shadcn/components/ui/card';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { relativeTime } from '@discava/common-web-utils/discussion';
import { usePublicMediaUrl } from '@discava/common-web-utils/public-media-url';
import { getUserIdentity } from '@discava/common-web-utils/user-profile';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { BookOpen, CirclePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { useInstructorApi } from '../../api';
import { CreateCourseDialog } from '../../components/create-course-dialog';
import { courseStatusStyles, reviewStateLabels } from '../../lib/course-status';
import { useInstructorCourses } from '../../lib/use-instructor-courses';

export const Route = createFileRoute('/_authenticated/')({
  component: RouteComponent,
});

const HOME_COURSE_LIMIT = 6;
const HOME_QUEUE_LIMIT = 10;
// The most gradingQueue.list returns in one call.
const MAX_QUEUE_LIMIT = 50;

function RouteComponent() {
  usePageTitle('Home');
  const auth = useAuth();
  const { displayName } = getUserIdentity(auth.user?.profile);
  const firstName = displayName.split(' ')[0];
  const today = new Intl.DateTimeFormat('en-AU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  const publicMediaUrl = usePublicMediaUrl();
  const coursesQuery = useInstructorCourses();

  const instructorApi = useInstructorApi();
  const [queueLimit, setQueueLimit] = useState(HOME_QUEUE_LIMIT);
  const queueQuery = useQuery({
    ...instructorApi.gradingQueue.list.queryOptions({ limit: queueLimit }),
    placeholderData: keepPreviousData,
  });

  // "Show all" swaps its own control for the longer list, so focus moves to the
  // section heading once the longer list has arrived.
  const queueHeadingRef = useRef<HTMLHeadingElement>(null);
  const [queueExpanding, setQueueExpanding] = useState(false);
  const queueLoadingMore =
    queueLimit > HOME_QUEUE_LIMIT && queueQuery.isPlaceholderData;
  useEffect(() => {
    if (queueExpanding && !queueQuery.isPlaceholderData) {
      setQueueExpanding(false);
      queueHeadingRef.current?.focus();
    }
  }, [queueExpanding, queueQuery.isPlaceholderData]);

  const activeCourses = coursesQuery.items.filter(
    (course) => course.status !== 'archived',
  );
  const isPending = coursesQuery.isPending;

  return (
    <div className="w-full space-y-6 pb-8">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-primary to-primary/80 px-6 py-6 text-primary-foreground shadow-sm sm:px-8">
        <div className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full border-[40px] border-white/10" />
        <div className="pointer-events-none absolute -bottom-20 right-36 size-48 rounded-full bg-white/5" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div>
            <p className="mb-2 text-sm font-medium text-primary-foreground/75">
              {today}
            </p>
            <h1 className="text-balance text-2xl font-bold tracking-tight sm:text-3xl">
              {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-5 text-primary-foreground/80">
              Your courses are below.
            </p>
          </div>
          {!isPending && !coursesQuery.isError && (
            <div
              className="grid grid-cols-1 gap-2 sm:gap-3"
              aria-label="Teaching overview"
            >
              <div className="min-w-20 rounded-xl bg-white/10 px-3 py-3 text-center backdrop-blur-sm sm:min-w-24">
                <p className="text-xl font-bold">{activeCourses.length}</p>
                <p className="text-xs text-primary-foreground/75">Courses</p>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="grading-queue-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="grading-queue-heading"
            ref={queueHeadingRef}
            tabIndex={-1}
            className="text-xl font-semibold tracking-tight"
          >
            Waiting for grading
          </h2>
          {queueQuery.data && queueQuery.data.total > 0 && (
            <Badge variant="secondary">{queueQuery.data.total} waiting</Badge>
          )}
        </div>
        {queueQuery.isPending ? (
          <p className="text-sm text-muted-foreground">
            Loading the grading queue…
          </p>
        ) : queueQuery.isError ? (
          <ErrorAlert
            type="error"
            header="Couldn't load the grading queue"
            onRetry={() => void queueQuery.refetch()}
          >
            {apiErrorMessage(queueQuery.error)}
          </ErrorAlert>
        ) : queueQuery.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing is waiting for grading.
          </p>
        ) : (
          <Card className="py-0" aria-busy={queueLoadingMore}>
            <ul className="divide-y">
              {queueQuery.data.items.map((entry) => (
                <li
                  key={`${entry.courseId}#${entry.contentItemId}#${entry.userId}`}
                >
                  <Link
                    to="/my-courses/$courseId/assignments/$contentItemId/submissions/$userId"
                    params={{
                      courseId: entry.courseId,
                      contentItemId: entry.contentItemId,
                      userId: entry.userId,
                    }}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-muted/50"
                  >
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                      <span className="font-medium">{entry.displayName}</span>
                      <span className="text-muted-foreground">
                        {' · '}
                        {entry.assignmentTitle}
                        {' · '}
                        {entry.courseTitle}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      Submitted {relativeTime(entry.submittedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {queueQuery.data.items.length < queueQuery.data.total && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t px-5 py-3 text-sm text-muted-foreground">
                <p>
                  Showing the {queueQuery.data.items.length} longest-waiting of{' '}
                  {queueQuery.data.total}
                </p>
                {(queueLimit < MAX_QUEUE_LIMIT || queueLoadingMore) && (
                  <PendingButton
                    variant="outline"
                    size="sm"
                    type="button"
                    pending={queueLoadingMore}
                    pendingLabel="Loading…"
                    onClick={() => {
                      setQueueExpanding(true);
                      setQueueLimit(MAX_QUEUE_LIMIT);
                    }}
                  >
                    {queueQuery.data.total <= MAX_QUEUE_LIMIT
                      ? `Show all ${queueQuery.data.total}`
                      : `Show ${MAX_QUEUE_LIMIT}`}
                  </PendingButton>
                )}
              </div>
            )}
          </Card>
        )}
      </section>

      <section className="space-y-4" aria-labelledby="courses-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2
            id="courses-heading"
            className="text-xl font-semibold tracking-tight"
          >
            Your courses
          </h2>
          <div className="flex gap-2">
            <CreateCourseDialog
              trigger={
                <Button size="sm" type="button">
                  Create a course
                </Button>
              }
            />
            <Button variant="outline" size="sm" asChild>
              <Link to="/my-courses">View all courses</Link>
            </Button>
          </div>
        </div>
        {isPending ? (
          <div className="py-12">
            <LoadingState label="Loading your courses…" />
          </div>
        ) : coursesQuery.isError ? (
          <ErrorAlert
            type="error"
            header="Couldn't load your courses"
            onRetry={() => void coursesQuery.refetch()}
          >
            {apiErrorMessage(coursesQuery.error)}
          </ErrorAlert>
        ) : activeCourses.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {activeCourses.slice(0, HOME_COURSE_LIMIT).map((course) => {
              const imageUrl = publicMediaUrl(course.imageKey);
              const status = reviewStateLabels[course.reviewState];
              return (
                <Link
                  key={course.courseId}
                  to="/my-courses/$courseId"
                  params={{ courseId: course.courseId }}
                  className="block h-full min-w-0"
                >
                  <Card className="h-full gap-4 overflow-hidden py-0 transition-shadow hover:shadow-md">
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt=""
                        width={640}
                        height={360}
                        loading="lazy"
                        className="aspect-video w-full object-cover"
                      />
                    ) : (
                      <div
                        data-testid="course-placeholder"
                        className="flex aspect-video items-end bg-gradient-to-br from-emerald-500/25 to-teal-500/10 p-5 text-emerald-700 dark:text-emerald-300"
                      >
                        <div className="flex size-11 items-center justify-center rounded-xl bg-background/85 shadow-sm backdrop-blur-sm">
                          <BookOpen className="size-5" />
                        </div>
                      </div>
                    )}
                    <CardHeader className="px-5 pb-5">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
                        <CardTitle
                          className="min-w-0 break-words [overflow-wrap:anywhere] text-base leading-5"
                          // biome-ignore lint/a11y/useSemanticElements: CardTitle renders a div; the page's course titles are level-3 headings
                          role="heading"
                          aria-level={3}
                        >
                          {course.title}
                        </CardTitle>
                        <Badge
                          className={`shrink-0 ${courseStatusStyles[status]}`}
                        >
                          {status}
                        </Badge>
                      </div>
                    </CardHeader>
                  </Card>
                </Link>
              );
            })}
          </div>
        ) : (
          <Card className="border-dashed py-12 text-center">
            <CardContent>
              <BookOpen className="mx-auto size-8 text-muted-foreground" />
              <h3 className="mt-4 font-semibold">
                You don't teach any courses yet
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Create your first course to get started.
              </p>
              <CreateCourseDialog
                trigger={
                  <Button className="mt-4" type="button">
                    <CirclePlus /> Create a course
                  </Button>
                }
              />
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
