/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  StatusMessage,
  useStatusMessage,
} from '@discava/common-shadcn/components/status-message';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { formatDate } from '@discava/common-web-utils/date-time';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  Link,
  useNavigate,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useAdminApi } from '../../api';
import { reviewsSearch } from '../-search';

export const REASON_MAX = 200;

const date = formatDate;

interface ReviewToRemove {
  reviewerId: string;
  reviewerName: string;
}

// Asks why, then removes the review. A failed removal keeps the dialog open
// with what was typed.
function RemoveDialog({
  courseId,
  review,
  onClose,
  onRemoved,
  onCloseAutoFocus,
}: {
  courseId: string;
  review: ReviewToRemove | undefined;
  onClose: () => void;
  onRemoved: (reviewerId: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const trpc = useAdminApi();
  const queryClient = useQueryClient();
  const remove = useMutation(trpc.review.remove.mutationOptions());
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string>();
  const reasonField = useRef<HTMLTextAreaElement>(null);

  const close = () => {
    setReason('');
    setProblem(undefined);
    remove.reset();
    onClose();
  };
  const guard = useDiscardGuard({
    dirty: reason.trim() !== '',
    discard: close,
  });
  const submit = async () => {
    if (!review || remove.isPending) {
      return;
    }
    if (reason.trim() === '') {
      setProblem("Enter a reason. It's kept on record with the removal.");
      reasonField.current?.focus();
      return;
    }
    try {
      await remove.mutateAsync({
        courseId,
        reviewerId: review.reviewerId,
        reason: reason.trim(),
      });
    } catch {
      // Shown in the dialog.
      return;
    }
    onRemoved(review.reviewerId);
    close();
    void queryClient.invalidateQueries(trpc.review.pathFilter());
  };

  return (
    <Dialog
      open={review !== undefined}
      onOpenChange={(open) => !open && guard.requestClose()}
    >
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={onCloseAutoFocus}
        {...guard.contentProps}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>Remove review</DialogTitle>
            <DialogDescription>
              {`${review?.reviewerName ?? 'The student'}'s review will no longer count towards the course's rating or be shown to anyone. This can't be undone.`}
            </DialogDescription>
          </DialogHeader>

          {remove.isError && (
            <ErrorAlert type="error" header="Couldn't remove the review">
              {apiErrorMessage(remove.error)}
            </ErrorAlert>
          )}

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label htmlFor="removal-reason">Reason</Label>
              <span
                id="removal-reason-count"
                className="text-xs text-muted-foreground"
              >{`${reason.length}/${REASON_MAX}`}</span>
            </div>
            <Textarea
              id="removal-reason"
              ref={reasonField}
              aria-invalid={Boolean(problem)}
              aria-describedby={`removal-reason-count${problem ? ' removal-reason-error' : ''}`}
              value={reason}
              maxLength={REASON_MAX}
              rows={4}
              onChange={(event) => {
                setReason(event.target.value);
                setProblem(undefined);
              }}
            />
            {problem && (
              <p id="removal-reason-error" className="text-sm text-destructive">
                {problem}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <PendingButton
              type="submit"
              variant="destructive"
              pending={remove.isPending}
              pendingLabel="Removing…"
            >
              Remove review
            </PendingButton>
          </DialogFooter>
        </form>
        {guard.confirmation}
      </DialogContent>
    </Dialog>
  );
}

function CourseReviews({
  courseId,
  onAnnounce,
}: {
  courseId: string;
  onAnnounce: (message: string) => void;
}) {
  const trpc = useAdminApi();
  const [removing, setRemoving] = useState<ReviewToRemove>();
  const returnFocus = useReturnFocus(removing !== undefined);
  const list = useRef<HTMLUListElement>(null);
  const reviewItems = useRef(new Map<string, HTMLLIElement>());
  const removedId = useRef<string>(undefined);
  const focusFirstNew = useRef<number>(undefined);
  const query = useInfiniteQuery(
    trpc.review.list.infiniteQueryOptions(
      { courseId },
      { getNextPageParam: (lastPage) => lastPage.cursor },
    ),
  );
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];

  // After Load more, focus the first review it added.
  useEffect(() => {
    const index = focusFirstNew.current;
    const added = index === undefined ? undefined : items[index];
    if (added) {
      focusFirstNew.current = undefined;
      reviewItems.current.get(added.reviewerId)?.focus();
    }
  }, [items]);

  const loadMore = async () => {
    const before = items.length;
    const result = await query.fetchNextPage();
    const after =
      result.data?.pages.reduce((n, page) => n + page.items.length, 0) ?? 0;
    if (after > before) {
      focusFirstNew.current = before;
    } else {
      list.current?.focus();
    }
  };

  // The first page names the course, so a course opened from a link is named.
  const course = query.data?.pages[0]?.course;

  if (query.isPending) {
    return <LoadingState label="Loading the reviews…" />;
  }
  if (query.isError) {
    const code = query.error.data?.code;
    if (code === 'NOT_FOUND' || code === 'BAD_REQUEST') {
      return (
        <ErrorAlert type="info" header="No course has this ID">
          Check the link you followed.{' '}
          <Link
            to="/reviews"
            search={{ course: undefined, title: undefined }}
            className="underline underline-offset-4"
          >
            Choose another course
          </Link>
        </ErrorAlert>
      );
    }
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load the reviews"
        onRetry={() => query.refetch()}
      >
        {apiErrorMessage(query.error)}
      </ErrorAlert>
    );
  }
  const heading = course && (
    <h2 className="break-words text-lg font-semibold">
      {`Reviews of ${course.title}`}
      {course.status === 'archived' && ' (archived)'}
    </h2>
  );
  if (items.length === 0) {
    return (
      <>
        {heading}
        <p className="text-sm text-muted-foreground">No reviews yet.</p>
      </>
    );
  }

  return (
    <>
      {heading}
      <ul
        ref={list}
        tabIndex={-1}
        aria-label="Reviews"
        className="divide-y rounded-xl border focus-visible:outline-2 focus-visible:outline-ring"
        aria-busy={query.isFetchingNextPage}
      >
        {items.map((item) => (
          <li
            key={item.reviewerId}
            ref={(element) => {
              if (element) {
                reviewItems.current.set(item.reviewerId, element);
              } else {
                reviewItems.current.delete(item.reviewerId);
              }
            }}
            tabIndex={-1}
            aria-label={`Review by ${item.reviewerName}`}
            className="space-y-3 p-4 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="min-w-0 break-words font-medium">
                  {item.reviewerName}{' '}
                  {item.status === 'removed' && (
                    <Badge variant="outline">Removed</Badge>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span role="img" aria-label={`${item.rating} out of 5 stars`}>
                    {`${'★'.repeat(item.rating)}${'☆'.repeat(5 - item.rating)}`}
                  </span>{' '}
                  · {date(item.createdAt)}
                  {item.editedAt ? ' · edited' : ''}
                </p>
              </div>
              {item.status === 'visible' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove ${item.reviewerName}'s review`}
                  onClick={() =>
                    setRemoving({
                      reviewerId: item.reviewerId,
                      reviewerName: item.reviewerName,
                    })
                  }
                >
                  Remove
                </Button>
              )}
            </div>
            {item.text && (
              <p className="whitespace-pre-line break-words text-sm [overflow-wrap:anywhere]">
                {item.text}
              </p>
            )}
            {item.response && (
              <div className="rounded-lg bg-muted/40 p-3 text-sm">
                <p className="min-w-0 break-words text-xs font-medium text-muted-foreground">
                  {`Response from ${item.response.byName} · ${date(item.response.at)}`}
                </p>
                <p className="mt-1 whitespace-pre-line break-words [overflow-wrap:anywhere]">
                  {item.response.text}
                </p>
              </div>
            )}
            {item.status === 'removed' && (
              <p className="text-sm text-muted-foreground">
                {`Removed${item.removedAt ? ` on ${date(item.removedAt)}` : ''}: `}
                <span className="break-words text-foreground [overflow-wrap:anywhere]">
                  {item.removedReason}
                </span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {query.hasNextPage && (
        <PendingButton
          variant="outline"
          onClick={loadMore}
          pending={query.isFetchingNextPage}
          pendingLabel="Loading more…"
        >
          Load more
        </PendingButton>
      )}
      <RemoveDialog
        courseId={courseId}
        review={removing}
        onClose={() => setRemoving(undefined)}
        onRemoved={(reviewerId) => {
          removedId.current = reviewerId;
          onAnnounce('Review removed.');
        }}
        onCloseAutoFocus={(event) => {
          const element =
            removedId.current && reviewItems.current.get(removedId.current);
          removedId.current = undefined;
          if (element) {
            event.preventDefault();
            element.focus();
            return;
          }
          returnFocus.onCloseAutoFocus(event);
        }}
      />
    </>
  );
}

// Finds a course by part of its title. The title and the chosen course are in
// the address, so a link opens the same view.
function CoursePicker({
  courseId,
  title,
}: {
  courseId: string;
  title: string | undefined;
}) {
  const trpc = useAdminApi();
  const navigate = useNavigate({ from: '/reviews' });
  const [text, setText] = useState(title ?? '');
  // The address can change under the field (back, a cleared search).
  useEffect(() => setText(title ?? ''), [title]);
  const results = useRef<HTMLUListElement>(null);
  const courses = useInfiniteQuery(
    trpc.review.courses.infiniteQueryOptions(
      { title },
      {
        getNextPageParam: (lastPage) => lastPage.cursor,
        placeholderData: keepPreviousData,
      },
    ),
  );
  const items = courses.data?.pages.flatMap((page) => page.items) ?? [];

  // More courses can unmount its own button, so focus goes to the list.
  const loadMoreCourses = async () => {
    await courses.fetchNextPage();
    results.current?.focus();
  };

  return (
    <section
      aria-labelledby="find-course-heading"
      className="max-w-xl space-y-3"
    >
      <h2 id="find-course-heading" className="sr-only">
        Find a course
      </h2>
      <form
        role="search"
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault();
          void navigate({
            search: (previous) => ({
              ...previous,
              title: text.trim() || undefined,
            }),
          });
        }}
      >
        <Label htmlFor="review-course-title">Find a course by title</Label>
        <div className="flex flex-wrap items-start gap-2">
          <Input
            id="review-course-title"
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
              onClick={() =>
                void navigate({
                  search: (previous) => ({ ...previous, title: undefined }),
                })
              }
            >
              Clear
            </Button>
          )}
        </div>
      </form>

      {courses.isPending && <LoadingState label="Loading the courses…" />}
      {courses.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the courses"
          onRetry={() => courses.refetch()}
        >
          {apiErrorMessage(courses.error)}
        </ErrorAlert>
      )}
      {courses.data && items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {title === undefined
            ? 'No published or archived courses yet.'
            : `No published or archived courses have a title containing "${title}".`}
        </p>
      )}
      {items.length > 0 && (
        <>
          <ul
            ref={results}
            tabIndex={-1}
            aria-label="Courses"
            aria-busy={courses.isFetching}
            className="divide-y rounded-xl border focus-visible:outline-2 focus-visible:outline-ring"
          >
            {items.map((course) => (
              <li key={course.courseId}>
                <Link
                  to="/reviews"
                  search={{ course: course.courseId, title }}
                  aria-current={course.courseId === courseId || undefined}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-2 text-sm hover:bg-muted/50 aria-[current]:bg-muted aria-[current]:font-medium"
                >
                  <span className="min-w-0 basis-full break-words sm:basis-auto">
                    {`${course.title}${course.status === 'archived' ? ' (archived)' : ''}`}
                  </span>{' '}
                  <span className="text-xs text-muted-foreground">
                    {`${course.ratingCount} ${course.ratingCount === 1 ? 'rating' : 'ratings'}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {courses.hasNextPage && (
            <PendingButton
              variant="outline"
              onClick={loadMoreCourses}
              pending={courses.isFetchingNextPage}
              pendingLabel="Loading more…"
            >
              More courses
            </PendingButton>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Admin removal of course reviews: find a published or archived course by
 * title, then see its reviews of every status and remove a visible one with a reason.
 */
export function ReviewsScreen() {
  usePageTitle('Reviews');
  const { course, title } = useSearch({ from: '/reviews' });
  const courseId = course ?? '';
  const navigate = useNavigate({ from: '/reviews' });
  const address = useRouterState({ select: (state) => state.location.search });

  // An empty or over-long course is dropped from the address, without adding
  // a step to Back.
  useEffect(() => {
    const clean = reviewsSearch(address);
    const dropped = (['course', 'title'] as const).filter(
      (key) => key in address && clean[key] === undefined,
    );
    if (dropped.length > 0) {
      void navigate({
        search: (previous) => ({
          course: dropped.includes('course') ? undefined : previous.course,
          title: dropped.includes('title') ? undefined : previous.title,
        }),
        replace: true,
      });
    }
  }, [address, navigate]);
  const [announcement, announce] = useStatusMessage();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Reviews</h1>
        <p className="text-sm text-muted-foreground">
          Remove a course review that breaks the rules. A removed review stays
          on record with its reason, no longer counts towards the course's
          rating, and its author can't post another.
        </p>
      </header>

      <StatusMessage {...announcement} visuallyHidden />

      <CoursePicker courseId={courseId} title={title} />

      {courseId && (
        <CourseReviews
          key={courseId}
          courseId={courseId}
          onAnnounce={announce}
        />
      )}
    </div>
  );
}
