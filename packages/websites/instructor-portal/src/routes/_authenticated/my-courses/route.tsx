/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@discava/common-shadcn/components/ui/card';
import { Input } from '@discava/common-shadcn/components/ui/input';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@discava/common-shadcn/components/ui/toggle-group';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { usePublicMediaUrl } from '@discava/common-web-utils/public-media-url';
import { useQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  type SearchSchemaInput,
  stripSearchParams,
} from '@tanstack/react-router';
import { BookOpen, CirclePlus, Search, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useInstructorApi } from '../../../api';
import { CreateCourseDialog } from '../../../components/create-course-dialog';
import { correctSearch } from '../../../lib/canonical-search';
import {
  courseStatusStyles,
  reviewStateLabels,
} from '../../../lib/course-status';
import { useInstructorCourses } from '../../../lib/use-instructor-courses';

const statuses = [
  'all',
  'published',
  'draft',
  'in_review',
  'taken_down',
  'archived',
] as const;
type StatusFilter = (typeof statuses)[number];
const defaultSearch = { status: 'all' as StatusFilter, q: '' };
const MAX_QUERY_LENGTH = 200;
const SEARCH_DEBOUNCE_MS = 250;
const normaliseQuery = (text: string) =>
  text.trim().slice(0, MAX_QUERY_LENGTH).trim();

// The filter and the search live in the address, so a view survives a reload
// and can be shared. A value at its default is left out of the address.
export const Route = createFileRoute('/_authenticated/my-courses')({
  validateSearch: (
    search: Record<string, unknown> & SearchSchemaInput,
  ): { status: StatusFilter; q: string } => ({
    status: statuses.includes(search.status as StatusFilter)
      ? (search.status as StatusFilter)
      : 'all',
    q: typeof search.q === 'string' ? normaliseQuery(search.q) : '',
  }),
  search: { middlewares: [stripSearchParams(defaultSearch)] },
  // An invalid value in the address is replaced by the one it fell back to.
  beforeLoad: ({ search, location }) =>
    correctSearch(location.search, {
      status: search.status === 'all' ? undefined : search.status,
      q: search.q || undefined,
    }),
  component: RouteComponent,
});

const courseSurface =
  'from-emerald-500/25 to-teal-500/10 text-emerald-700 dark:text-emerald-300';

const updatedFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' });

const filterLabels: Record<StatusFilter, string> = {
  all: 'All',
  published: 'Published',
  draft: 'Draft',
  in_review: 'Waiting for review',
  taken_down: 'Taken down',
  archived: 'Archived',
};

function RouteComponent() {
  usePageTitle('My Courses');
  const { status, q } = Route.useSearch();
  const navigate = Route.useNavigate();
  // The box keeps what's typed; the address follows once typing pauses.
  const [query, setQuery] = useState(q);
  const searchRef = useRef<HTMLInputElement>(null);
  const normalisedQuery = query.trim().toLocaleLowerCase();

  // Back and Forward change the address, and the box follows. What this page
  // wrote itself is not copied back: the box may hold more than the address
  // does (a trailing space, a key typed since).
  const written = useRef(q);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setQuery(q);
  }, [q]);
  useEffect(() => {
    const typed = normaliseQuery(query);
    if (typed === q) return;
    const timer = setTimeout(() => {
      written.current = typed;
      void navigate({
        search: (prev) => ({ ...prev, q: typed }),
        replace: true,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, q, navigate]);

  const instructorTrpc = useInstructorApi();
  const publicMediaUrl = usePublicMediaUrl();
  const coursesQuery = useInstructorCourses();

  // Enrolments come from the dashboard's analytics aggregates; until they
  // load (or if they fail) the figure is shown as unavailable, not as zero.
  const summariesQuery = useQuery(
    instructorTrpc.analytics.courseSummaries.queryOptions(),
  );
  const enrolmentsByCourse = new Map(
    (summariesQuery.data ?? []).map((summary) => [
      summary.courseId,
      summary.enrolments,
    ]),
  );

  const courses = coursesQuery.items.map((course) => ({
    courseId: course.courseId,
    title: course.title,
    description: course.description,
    imageUrl: publicMediaUrl(course.imageKey),
    reviewState: course.reviewState,
    status: reviewStateLabels[course.reviewState],
    enrolments: enrolmentsByCourse.get(course.courseId),
    updatedAt: course.updatedAt,
  }));

  const publishedCourses = courses.filter(
    (course) => course.status === 'Published',
  );
  const draftCourses = courses.filter((course) => course.status === 'Draft');
  const archivedCourses = courses.filter(
    (course) => course.status === 'Archived',
  );
  const publishedEnrolments = publishedCourses.reduce(
    (total, course) => total + (course.enrolments ?? 0),
    0,
  );
  const summaryReady = !coursesQuery.isPending && !coursesQuery.isError;
  const plural = (count: number, noun: string) =>
    `${count} ${noun}${count === 1 ? '' : 's'}`;

  const matches = (course: (typeof courses)[number], needle: string) =>
    (status === 'all' || course.reviewState === status) &&
    (!needle || course.title.toLocaleLowerCase().includes(needle));
  const visibleCourses = courses.filter((course) =>
    matches(course, normalisedQuery),
  );
  // The count is announced from the address, which follows the box once
  // typing pauses, so a screen reader hears the settled count and not one per
  // keystroke.
  const settledCount = courses.filter((course) =>
    matches(course, q.trim().toLocaleLowerCase()),
  ).length;

  return (
    <div className="w-full space-y-6 pb-8">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium text-primary">
            <BookOpen className="size-4" /> Teaching
          </div>
          <h1 className="text-balance text-2xl font-bold tracking-tight sm:text-3xl">
            My Courses
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage every course you teach and see how many students are
            enrolled.
          </p>
        </div>
        <CreateCourseDialog
          trigger={
            <Button>
              <CirclePlus /> Create course
            </Button>
          }
        />
      </section>

      <section
        className="grid gap-3 sm:grid-cols-3"
        aria-label="Course summary"
      >
        {[
          {
            label: 'Active courses',
            value: publishedCourses.length,
            detail: summariesQuery.isSuccess
              ? `${plural(publishedEnrolments, 'enrolment')} in total`
              : undefined,
          },
          { label: 'Draft courses', value: draftCourses.length },
          { label: 'Archived courses', value: archivedCourses.length },
        ].map((metric) => (
          <Card key={metric.label} className="gap-2 py-4">
            <CardContent className="px-5">
              <p className="text-sm text-muted-foreground">{metric.label}</p>
              <p className="mt-1 text-2xl font-bold">
                {summaryReady ? metric.value : '–'}
              </p>
              {summaryReady && metric.detail && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {metric.detail}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="space-y-4" aria-labelledby="course-list-heading">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <h2 id="course-list-heading" className="text-lg font-semibold">
              All courses
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {summaryReady && `${plural(settledCount, 'course')} shown`}
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by title"
                autoComplete="off"
                aria-label="Search courses"
                className="pl-9"
              />
            </div>
            <ToggleGroup
              type="single"
              value={status}
              onValueChange={(value) => {
                if (value)
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      status: value as StatusFilter,
                    }),
                  });
              }}
              variant="outline"
              size="sm"
              className="max-w-full overflow-x-auto"
              aria-label="Filter courses by status"
            >
              {statuses.map((item) => (
                <ToggleGroupItem
                  key={item}
                  value={item}
                  aria-label={`Show ${filterLabels[item].toLowerCase()} courses`}
                >
                  {filterLabels[item]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        </div>

        {coursesQuery.isPending ? (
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
        ) : visibleCourses.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleCourses.map((course) => (
              <Card
                key={course.courseId}
                className="h-full min-w-0 gap-4 overflow-hidden py-0 transition-shadow hover:shadow-md"
              >
                {course.imageUrl ? (
                  <img
                    src={course.imageUrl}
                    alt=""
                    width={640}
                    height={360}
                    loading="lazy"
                    className="aspect-video w-full object-cover"
                  />
                ) : (
                  <div
                    className={`flex aspect-video items-end bg-gradient-to-br p-5 ${courseSurface}`}
                  >
                    <div className="flex size-11 items-center justify-center rounded-xl bg-background/85 shadow-sm backdrop-blur-sm">
                      <BookOpen className="size-5" />
                    </div>
                  </div>
                )}
                <CardHeader className="gap-3 px-5">
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <CardTitle className="min-w-0 break-words [overflow-wrap:anywhere] text-base leading-5">
                        {course.title}
                      </CardTitle>
                    </div>
                    <Badge
                      className={`shrink-0 ${courseStatusStyles[course.status]}`}
                    >
                      {course.status}
                    </Badge>
                  </div>
                  <CardDescription className="line-clamp-3 break-words [overflow-wrap:anywhere]">
                    {course.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="mt-auto space-y-4 px-5 pb-5">
                  <div className="rounded-lg border bg-muted/20 py-3 text-center">
                    <Users className="mx-auto size-4 text-muted-foreground" />
                    <p className="mt-1 text-sm font-semibold">
                      {course.enrolments ?? '–'}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Enrolments
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Updated {updatedFormat.format(new Date(course.updatedAt))}
                  </p>
                  <Button variant="outline" className="w-full" asChild>
                    <Link
                      to="/my-courses/$courseId"
                      params={{ courseId: course.courseId }}
                      aria-label={`Open course: ${course.title}`}
                    >
                      Open course
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : courses.length === 0 ? (
          <Card className="border-dashed py-12 text-center">
            <CardContent>
              <BookOpen className="mx-auto size-8 text-muted-foreground" />
              <h3 className="mt-4 font-semibold">
                You don't teach any courses yet
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Create your first course to start teaching.
              </p>
              <div className="mt-4 flex justify-center">
                <CreateCourseDialog
                  trigger={
                    <Button>
                      <CirclePlus /> Create course
                    </Button>
                  }
                />
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-dashed py-12 text-center">
            <CardContent>
              <Search className="mx-auto size-8 text-muted-foreground" />
              <h3 className="mt-4 font-semibold">No courses found</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Try another search or status filter.
              </p>
              <Button
                variant="outline"
                className="mt-4"
                type="button"
                onClick={() => {
                  setQuery('');
                  void navigate({
                    search: (prev) => ({ ...prev, status: 'all', q: '' }),
                    replace: true,
                  });
                  searchRef.current?.focus();
                }}
              >
                Clear filters
              </Button>
            </CardContent>
          </Card>
        )}
      </section>
    </div>
  );
}
