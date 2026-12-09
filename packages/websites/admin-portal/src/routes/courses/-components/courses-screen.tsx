/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { formatDate } from '@discava/common-web-utils/date-time';
import { formatPrice } from '@discava/common-web-utils/price';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAdminApi } from '../../../api';
import { COURSE_STATES, type CourseState } from '../../-search';
import { parseCourseRef } from './course-ref';

export const STATE_LABELS: Record<CourseState, string> = {
  in_review: 'Waiting for review',
  draft: 'Draft',
  published: 'Published',
  taken_down: 'Taken down',
  archived: 'Archived',
};

export const date = formatDate;

export const price = (amount: number, currency?: string) =>
  formatPrice(amount, currency ?? 'USD');

function OpenACourse() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  const field = useRef<HTMLInputElement>(null);

  return (
    <form
      className="max-w-xl space-y-1"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const courseId = parseCourseRef(text);
        if (!courseId) {
          setProblem(
            'That is not a course link or ID. Paste a link from the student or instructor portal, or a course ID.',
          );
          field.current?.focus();
          return;
        }
        void navigate({ to: '/courses/$courseId', params: { courseId } });
      }}
    >
      <Label htmlFor="open-course">Open a course</Label>
      <div className="flex flex-wrap items-start gap-2">
        <Input
          id="open-course"
          ref={field}
          className="min-w-0 flex-1 basis-60"
          value={text}
          placeholder="Course link or ID"
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? 'open-course-error' : undefined}
          onChange={(event) => {
            setText(event.target.value);
            setProblem(undefined);
          }}
        />
        <Button type="submit" variant="outline">
          Open
        </Button>
      </div>
      {problem && (
        <p
          id="open-course-error"
          role="alert"
          className="text-sm text-destructive"
        >
          {problem}
        </p>
      )}
    </form>
  );
}

function FindByTitle({ state, title }: { state: CourseState; title?: string }) {
  const navigate = useNavigate();
  const [text, setText] = useState(title ?? '');
  // The address can change under the field (back, a cleared search).
  useEffect(() => setText(title ?? ''), [title]);

  return (
    <form
      className="max-w-xl space-y-1"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        void navigate({
          to: '/courses',
          search: { state, title: text.trim() || undefined },
        });
      }}
    >
      <Label htmlFor="find-course">Find by title</Label>
      <div className="flex flex-wrap items-start gap-2">
        <Input
          id="find-course"
          className="min-w-0 flex-1 basis-60"
          value={text}
          maxLength={200}
          placeholder="Part of a course title"
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
        {title !== undefined && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => void navigate({ to: '/courses', search: { state } })}
          >
            Clear
          </Button>
        )}
      </div>
    </form>
  );
}

const cell = 'px-2 py-2 max-sm:block max-sm:px-0 max-sm:py-0.5 sm:first:pl-0';
const label = 'text-muted-foreground sm:hidden';

/** Courses by review state, with a way to open one from a link or an ID. */
export function CoursesScreen() {
  usePageTitle('Courses');
  const trpc = useAdminApi();
  const { state, title } = useSearch({ strict: false }) as {
    state: CourseState;
    title?: string;
  };
  const navigate = useNavigate();
  const list = useRef<HTMLDivElement>(null);
  const query = useInfiniteQuery(
    trpc.course.list.infiniteQueryOptions(
      { state, title, limit: 20 },
      {
        getNextPageParam: (lastPage) => lastPage.cursor ?? undefined,
        placeholderData: keepPreviousData,
      },
    ),
  );
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const queue = state === 'in_review';
  // A page can come back empty with a cursor (the server filters after it
  // reads), so keep reading until a course turns up or the pages run out.
  const looking =
    query.data !== undefined && items.length === 0 && query.hasNextPage;
  const { fetchNextPage, isFetchingNextPage } = query;
  useEffect(() => {
    if (looking && !isFetchingNextPage) {
      void fetchNextPage();
    }
  }, [looking, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Courses</h1>
        <p className="text-sm text-muted-foreground">
          Check a course before learners can see it, or look at one that has
          already been decided.
        </p>
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="space-y-1">
          <Label htmlFor="course-state">Show</Label>
          <select
            id="course-state"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={state}
            onChange={(event) =>
              void navigate({
                to: '/courses',
                search: { state: event.target.value as CourseState, title },
              })
            }
          >
            {COURSE_STATES.map((value) => (
              <option key={value} value={value}>
                {STATE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <FindByTitle state={state} title={title} />
        </div>
        <div className="min-w-0 flex-1 basis-60">
          <OpenACourse />
        </div>
      </div>

      {(query.isPending || looking) && (
        <LoadingState label="Loading the courses…" />
      )}
      {query.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the courses"
          onRetry={() => query.refetch()}
        >
          {apiErrorMessage(query.error)}
        </ErrorAlert>
      )}
      {query.data && items.length === 0 && !looking && (
        <p className="text-sm text-muted-foreground">
          {title !== undefined
            ? queue
              ? `No courses waiting for review have a title containing "${title}".`
              : `No ${STATE_LABELS[state].toLowerCase()} courses have a title containing "${title}".`
            : queue
              ? 'No courses are waiting for review'
              : `No ${STATE_LABELS[state].toLowerCase()} courses.`}
        </p>
      )}
      {items.length > 0 && (
        <div
          ref={list}
          tabIndex={-1}
          aria-busy={query.isPlaceholderData || query.isFetchingNextPage}
          className="focus-visible:outline-2 focus-visible:outline-ring"
        >
          <table className="w-full text-left text-sm max-sm:block">
            <caption className="sr-only">{STATE_LABELS[state]}</caption>
            <thead className="border-b text-muted-foreground max-sm:hidden">
              <tr>
                {[
                  'Title',
                  'Instructors',
                  'Price',
                  queue ? 'Submitted' : 'Status',
                  'Last change',
                ].map((heading) => (
                  <th
                    key={heading}
                    className="px-2 py-2 font-medium first:pl-0"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {items.map((course) => (
                <tr
                  key={course.courseId}
                  className="border-b max-sm:block max-sm:py-3"
                >
                  <td
                    className={`${cell} min-w-0 font-medium [overflow-wrap:anywhere]`}
                  >
                    <Link
                      to="/courses/$courseId"
                      params={{ courseId: course.courseId }}
                      search={{ state, title }}
                      className="underline-offset-4 hover:underline"
                    >
                      {course.title}
                    </Link>
                  </td>
                  <td className={`${cell} [overflow-wrap:anywhere]`}>
                    <span className={label}>Instructors: </span>
                    {course.instructorNames.join(', ')}
                  </td>
                  <td className={cell}>
                    <span className={label}>Price: </span>
                    {price(course.priceAmount, course.currency)}
                  </td>
                  <td className={cell}>
                    <span className={label}>
                      {queue ? 'Submitted: ' : 'Status: '}
                    </span>
                    {queue && course.submittedAt ? (
                      date(course.submittedAt)
                    ) : (
                      <Badge variant="outline">
                        {STATE_LABELS[course.state]}
                      </Badge>
                    )}
                    {course.takenDown && queue && (
                      <Badge variant="outline" className="ml-1">
                        Taken down earlier
                      </Badge>
                    )}
                  </td>
                  <td className={cell}>
                    <span className={label}>Last change: </span>
                    {date(course.updatedAt)}
                    {course.changedAfterSubmission && (
                      <Badge variant="outline" className="ml-1">
                        Changed after submission
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && query.hasNextPage && (
        <PendingButton
          variant="outline"
          pending={query.isFetchingNextPage}
          pendingLabel="Loading more…"
          onClick={async () => {
            await query.fetchNextPage();
            list.current?.focus();
          }}
        >
          Show more
        </PendingButton>
      )}
    </div>
  );
}
