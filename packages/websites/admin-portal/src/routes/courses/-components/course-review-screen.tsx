/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { useBreadcrumbLabel } from '@discava/common-shadcn/components/breadcrumb-label';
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
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useRuntimeConfig } from '@discava/common-web-utils/runtime-config';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useAdminApi } from '../../../api';
import type { CourseState } from '../../-search';
import { date, price, STATE_LABELS } from './courses-screen';
import { RequestChangesDialog } from './request-changes-dialog';
import { TakeDownDialog } from './take-down-dialog';

// An unknown or malformed ID: asking again cannot help.
const isUnknownId = (error: { data?: { code?: string } | null }) =>
  error.data?.code === 'NOT_FOUND' || error.data?.code === 'BAD_REQUEST';

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

const EVENT_LABELS = {
  submitted: 'Submitted for review',
  withdrawn: 'Withdrawn from review',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  taken_down: 'Taken down',
  restored: 'Restored',
  published: 'Published',
} as const;

// Asks before approving. A failed approval, a CONFLICT included, stays in the
// dialog and the course is read again.
function ApproveDialog({
  courseId,
  reviewedUpTo,
  open,
  onClose,
  onCloseAutoFocus,
  onApproved,
}: {
  courseId: string;
  // The course's `updatedAt` as shown on the screen: what was reviewed.
  reviewedUpTo: string;
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onApproved: () => void;
}) {
  const trpc = useAdminApi();
  const queryClient = useQueryClient();
  const approve = useMutation(trpc.course.approve.mutationOptions());

  const close = () => {
    approve.reset();
    onClose();
  };
  const submit = async () => {
    if (approve.isPending) {
      return;
    }
    try {
      const updated = await approve.mutateAsync({ courseId, reviewedUpTo });
      queryClient.setQueryData(trpc.course.get.queryKey({ courseId }), updated);
    } catch {
      // Shown in the dialog.
      void queryClient.invalidateQueries(
        trpc.course.get.queryFilter({ courseId }),
      );
      return;
    } finally {
      void queryClient.invalidateQueries(trpc.course.list.pathFilter());
      void queryClient.invalidateQueries(trpc.course.queueSummary.pathFilter());
    }
    onApproved();
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Approve this course</DialogTitle>
          <DialogDescription>
            The course is published and learners can find and buy it. Its
            instructors are told.
          </DialogDescription>
        </DialogHeader>
        {approve.isError && (
          <ErrorAlert type="error" header="Couldn't approve the course">
            {apiErrorMessage(approve.error)}
          </ErrorAlert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={approve.isPending}
            pendingLabel="Approving…"
            onClick={() => void submit()}
          >
            Approve course
          </PendingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Asks before restoring. A failed restore, a CONFLICT included, stays in the
// dialog and the course is read again.
function RestoreDialog({
  courseId,
  open,
  onClose,
  onCloseAutoFocus,
  onRestored,
}: {
  courseId: string;
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onRestored: () => void;
}) {
  const trpc = useAdminApi();
  const queryClient = useQueryClient();
  const restore = useMutation(trpc.course.restore.mutationOptions());

  const close = () => {
    restore.reset();
    onClose();
  };
  const submit = async () => {
    if (restore.isPending) {
      return;
    }
    try {
      const updated = await restore.mutateAsync({ courseId });
      queryClient.setQueryData(trpc.course.get.queryKey({ courseId }), updated);
    } catch {
      // Shown in the dialog.
      void queryClient.invalidateQueries(
        trpc.course.get.queryFilter({ courseId }),
      );
      return;
    } finally {
      void queryClient.invalidateQueries(trpc.course.list.pathFilter());
      void queryClient.invalidateQueries(trpc.course.queueSummary.pathFilter());
    }
    onRestored();
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        className="sm:max-w-lg"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Restore this course</DialogTitle>
          <DialogDescription>
            The course returns to the status it had before it was taken down. If
            that was published, learners can find and buy it again. Its
            instructors are told.
          </DialogDescription>
        </DialogHeader>
        {restore.isError && (
          <ErrorAlert type="error" header="Couldn't restore the course">
            {apiErrorMessage(restore.error)}
          </ErrorAlert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={restore.isPending}
            pendingLabel="Restoring…"
            onClick={() => void submit()}
          >
            Restore course
          </PendingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Published and archived (including taken down) courses can have reviews.
const REVIEWED_STATES: CourseState[] = ['published', 'archived', 'taken_down'];

/** One course for an administrator to check, and decide on. */
export function CourseReviewScreen() {
  const { courseId } = useParams({ strict: false }) as { courseId: string };
  const trpc = useAdminApi();
  const { portals } = useRuntimeConfig();
  const query = useQuery(trpc.course.get.queryOptions({ courseId }));
  const course = query.data;
  const [approving, setApproving] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [takingDown, setTakingDown] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const takeDownButton = useRef<HTMLButtonElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const approveButton = useRef<HTMLButtonElement>(null);
  const requestChangesButton = useRef<HTMLButtonElement>(null);
  const [announcement, announce] = useStatusMessage();
  const heading = useRef<HTMLHeadingElement>(null);

  // The list the admin came from, if they came from one.
  const from = useSearch({ strict: false }) as {
    state?: CourseState;
    title?: string;
  };

  usePageTitle(course?.title ?? 'Course', 'Courses');
  useBreadcrumbLabel(course?.title);

  // Go through the student portal's sign-in route: its session is separate
  // from this one, and a signed-out visitor sees an unpublished course as
  // "not found". Cognito's cookie signs the admin in silently and returns them.
  const learnerLink = portals?.StudentPortal
    ? `${portals.StudentPortal}/signin?redirect=${encodeURIComponent(
        `/learn/${courseId}`,
      )}`
    : undefined;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1
          ref={heading}
          tabIndex={-1}
          className="break-words text-2xl font-semibold focus-visible:outline-none"
        >
          {course?.title ?? 'Course'}
        </h1>
        <Link
          to="/courses"
          search={{ state: from.state ?? 'in_review', title: from.title }}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          Back to courses
        </Link>
      </header>

      <StatusMessage {...announcement} visuallyHidden />

      {query.isPending && <LoadingState label="Loading the course…" />}
      {query.isError &&
        (isUnknownId(query.error) ? (
          <ErrorAlert type="info" header="No course has this ID">
            Check the ID, or go back to Courses and open the course from the
            list.
          </ErrorAlert>
        ) : (
          <ErrorAlert
            type="error"
            header="Couldn't load the course"
            onRetry={() => query.refetch()}
          >
            {apiErrorMessage(query.error)}
          </ErrorAlert>
        ))}

      {course && (
        <>
          <section aria-labelledby="summary" className="space-y-3">
            <h2 id="summary" className="text-lg font-semibold">
              Summary
            </h2>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant="outline">{STATE_LABELS[course.state]}</Badge>
              {course.takenDown && course.state === 'in_review' && (
                <Badge variant="outline">Taken down earlier</Badge>
              )}
            </p>
            <p className="whitespace-pre-line break-words text-sm [overflow-wrap:anywhere]">
              {course.description}
            </p>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Instructors</dt>
              <dd className="break-words">
                {course.instructorNames.join(', ')}
              </dd>
              <dt className="text-muted-foreground">Price</dt>
              <dd>{price(course.priceAmount, course.currency)}</dd>
              <dt className="text-muted-foreground">Content</dt>
              <dd>
                {`${count(course.moduleCount, 'module')}, ${count(course.lessonCount, 'lesson')}, ${count(course.itemCount, 'item')}`}
              </dd>
              {course.submittedAt && (
                <>
                  <dt className="text-muted-foreground">Submitted</dt>
                  <dd>{date(course.submittedAt)}</dd>
                </>
              )}
              <dt className="text-muted-foreground">Last change</dt>
              <dd>
                {date(course.updatedAt)}
                {course.changedAfterSubmission && (
                  <Badge variant="outline" className="ml-1">
                    Changed after submission
                  </Badge>
                )}
              </dd>
            </dl>
            {course.takedown && (
              <p className="break-words text-sm">
                {`Taken down by ${course.takedown.byName} on ${date(course.takedown.at)}: `}
                <span className="whitespace-pre-line [overflow-wrap:anywhere]">
                  {course.takedown.reason}
                </span>
              </p>
            )}
            {/* A list with gaps, so two links never run together as one. */}
            {(REVIEWED_STATES.includes(course.state) || learnerLink) && (
              <ul
                aria-label="Course links"
                className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
              >
                {REVIEWED_STATES.includes(course.state) && (
                  <li>
                    <Link
                      to="/reviews"
                      search={{ course: courseId, title: undefined }}
                      className="underline underline-offset-4"
                    >
                      Reviews of this course
                    </Link>
                  </li>
                )}
                {learnerLink && (
                  <li>
                    <a
                      href={learnerLink}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4"
                    >
                      Open as a learner (new tab)
                    </a>
                  </li>
                )}
              </ul>
            )}
          </section>

          <section aria-labelledby="decision" className="space-y-2">
            <h2 id="decision" className="text-lg font-semibold">
              Decision
            </h2>
            {course.teachesCourse ? (
              <p className="text-sm text-muted-foreground">
                You teach this course, so another administrator must review it.
              </p>
            ) : (
              <>
                {course.state === 'in_review' && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      ref={approveButton}
                      type="button"
                      onClick={() => setApproving(true)}
                    >
                      Approve
                    </Button>
                    <Button
                      ref={requestChangesButton}
                      type="button"
                      variant="outline"
                      onClick={() => setRequesting(true)}
                    >
                      Request changes
                    </Button>
                  </div>
                )}
                {(course.state === 'published' ||
                  (course.state === 'archived' && course.wasPublished)) && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      ref={takeDownButton}
                      type="button"
                      variant="outline"
                      onClick={() => setTakingDown(true)}
                    >
                      Take down
                    </Button>
                  </div>
                )}
                {(course.state === 'taken_down' ||
                  (course.state === 'in_review' && course.takenDown)) && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      ref={restoreButton}
                      type="button"
                      variant="outline"
                      onClick={() => setRestoring(true)}
                    >
                      Restore
                    </Button>
                  </div>
                )}
                {course.state === 'archived' && !course.wasPublished && (
                  <p className="text-sm text-muted-foreground">
                    This course was never published, so there's nothing to take
                    down.
                  </p>
                )}
                {course.state === 'draft' && (
                  <p className="text-sm text-muted-foreground">
                    This course isn't waiting for review.
                  </p>
                )}
              </>
            )}
          </section>

          <section aria-labelledby="history" className="space-y-2">
            <h2 id="history" className="text-lg font-semibold">
              History
            </h2>
            {course.history.length === 0 ? (
              <p className="text-sm text-muted-foreground">No history yet.</p>
            ) : (
              <ul aria-label="History" className="divide-y rounded-xl border">
                {course.history.map((event) => (
                  <li key={event.eventId} className="space-y-1 p-3 text-sm">
                    <p className="break-words font-medium">
                      {`${EVENT_LABELS[event.type]} · ${event.actorName}`}
                      <span className="font-normal text-muted-foreground">
                        {` · ${date(event.occurredAt)}`}
                      </span>
                    </p>
                    {event.message && (
                      <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">
                        {event.message}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <ApproveDialog
        courseId={courseId}
        reviewedUpTo={course?.updatedAt ?? ''}
        open={approving}
        onClose={() => setApproving(false)}
        onCloseAutoFocus={(event) => {
          // Cancel and Escape leave the Approve button in place; after an
          // approval it is gone and the heading takes focus instead.
          if (approveButton.current) {
            event.preventDefault();
            approveButton.current.focus();
          }
        }}
        onApproved={() => {
          announce('Course approved.');
          // The Approve button is gone, so focus goes to the page's heading.
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
      <TakeDownDialog
        courseId={courseId}
        open={takingDown}
        onClose={() => setTakingDown(false)}
        onCloseAutoFocus={(event) => {
          // Cancel and Escape leave the button in place; after a takedown it
          // is gone and the heading takes focus instead.
          if (takeDownButton.current) {
            event.preventDefault();
            takeDownButton.current.focus();
          }
        }}
        onTakenDown={() => {
          announce('Course taken down.');
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
      <RestoreDialog
        courseId={courseId}
        open={restoring}
        onClose={() => setRestoring(false)}
        onCloseAutoFocus={(event) => {
          if (restoreButton.current) {
            event.preventDefault();
            restoreButton.current.focus();
          }
        }}
        onRestored={() => {
          announce('Course restored.');
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
      <RequestChangesDialog
        courseId={courseId}
        open={requesting}
        onClose={() => setRequesting(false)}
        onCloseAutoFocus={(event) => {
          // Cancel and Escape leave the button in place; after the feedback
          // is sent it is gone and the heading takes focus instead.
          if (requestChangesButton.current) {
            event.preventDefault();
            requestChangesButton.current.focus();
          }
        }}
        onSent={() => {
          announce('Changes requested.');
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
    </div>
  );
}
