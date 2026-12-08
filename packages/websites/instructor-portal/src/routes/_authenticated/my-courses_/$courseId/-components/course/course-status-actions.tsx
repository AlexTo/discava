/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@discava/common-shadcn/components/ui/alert-dialog';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Send } from 'lucide-react';
import { type RefObject, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';

// Draft: Publish, or Submit for review when the stage requires it. Waiting
// for review: when it was submitted. Taken down: Submit for review, or Ask for
// it to be restored when the stage doesn't require review (the same action: it
// puts the course in the administrators' queue). Archived: Restore. A
// published course has none.
export function CourseStatusActions(props: CourseStatusActionsProps) {
  // The withdraw dialog lives here, not in the in-review branch: when an
  // administrator decides first, the refreshed course leaves that branch and
  // the dialog must stay open to show why the withdrawal was refused.
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawButton = useRef<HTMLButtonElement>(null);
  return (
    <div id="course-actions" tabIndex={-1} className="outline-none">
      <StatusActions
        {...props}
        withdrawButton={withdrawButton}
        onWithdraw={() => setWithdrawing(true)}
      />
      <WithdrawFromReviewDialog
        courseId={props.courseId}
        open={withdrawing}
        onOpenChange={setWithdrawing}
        returnFocusTo={withdrawButton}
      />
    </div>
  );
}

type CourseStatusActionsProps = {
  courseId: string;
  title: string;
  review: {
    state: 'draft' | 'in_review' | 'published' | 'taken_down' | 'archived';
    required: boolean;
    submittedAt?: string;
    takenDown?: boolean;
  };
};

function StatusActions({
  courseId,
  title,
  review,
  onWithdraw,
  withdrawButton,
}: CourseStatusActionsProps & {
  onWithdraw: () => void;
  withdrawButton: RefObject<HTMLButtonElement | null>;
}) {
  switch (review.state) {
    case 'draft':
      return review.required ? (
        <SubmitForReviewDialog courseId={courseId} asRestore={false} />
      ) : (
        <PublishCourseDialog courseId={courseId} title={title} />
      );
    case 'taken_down':
      return (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {review.required
              ? 'An administrator took this course down. Fix what the reason says, then submit it for review to bring it back.'
              : 'An administrator took this course down. Fix what the reason says, then ask for it to be restored.'}
          </p>
          <SubmitForReviewDialog
            courseId={courseId}
            asRestore={!review.required}
          />
        </div>
      );
    case 'in_review':
      return (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {review.submittedAt
              ? `Waiting for review since ${new Date(
                  review.submittedAt,
                ).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
              : 'Waiting for review'}
          </p>
          <Button
            ref={withdrawButton}
            type="button"
            variant="outline"
            onClick={onWithdraw}
          >
            Withdraw from review
          </Button>
        </div>
      );
    case 'archived':
      return <RestoreCourseButton courseId={courseId} />;
    case 'published':
      return null;
  }
}

// Without required review the only course that can be submitted is a taken-down
// one, and the action is worded as asking for a restore.
function SubmitForReviewDialog({
  courseId,
  asRestore,
}: {
  courseId: string;
  asRestore: boolean;
}) {
  const label = asRestore ? 'Ask for it to be restored' : 'Submit for review';
  const [open, setOpen] = useState(false);
  const { course } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: submitForReview,
    reset,
    isPending,
    isSuccess,
    isError,
    error,
  } = useMutation(course.submitForReview.mutationOptions());

  return (
    <>
      <AlertDialog
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) {
            reset();
          }
        }}
      >
        <AlertDialogTrigger asChild>
          <Button type="button">{label}</Button>
        </AlertDialogTrigger>
        <AlertDialogContent
          className="sm:max-w-md"
          onCloseAutoFocus={(event) => {
            // Submitting removes this dialog's trigger, so the course's
            // heading takes focus instead of <body>.
            if (isSuccess) {
              event.preventDefault();
              document.querySelector<HTMLElement>('h1')?.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{label}</AlertDialogTitle>
            <AlertDialogDescription>
              {asRestore
                ? 'An administrator decides whether to bring the course back for learners. You can keep editing while you wait. The course needs at least one visible content item before it can be restored.'
                : 'An administrator checks your course before learners can see it. You can keep editing while you wait. The course needs at least one visible content item before it can be submitted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {isError && (
            <ErrorAlert
              type="error"
              header={
                asRestore
                  ? "Couldn't ask for the course to be restored"
                  : "Couldn't submit the course"
              }
            >
              {apiErrorMessage(error)}
            </ErrorAlert>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <PendingButton
              type="button"
              pending={isPending}
              pendingLabel={asRestore ? 'Asking…' : 'Submitting…'}
              onClick={async () => {
                try {
                  await submitForReview({ courseId });
                } catch {
                  // Surfaced via the error above; keep the dialog open.
                  return;
                }
                setOpen(false);
                void queryClient.invalidateQueries({
                  queryKey: course.view.queryKey({ courseId }),
                });
                void queryClient.invalidateQueries({
                  queryKey: course.reviewHistory.queryKey({ courseId }),
                });
              }}
            >
              {label}
            </PendingButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <StatusMessage
        message={
          isSuccess
            ? asRestore
              ? 'Asked for the course to be restored.'
              : 'Submitted for review.'
            : null
        }
      />
    </>
  );
}

function WithdrawFromReviewDialog({
  courseId,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The button that opened the dialog. There is no trigger element, so Radix
  // has nothing to return focus to.
  returnFocusTo: RefObject<HTMLButtonElement | null>;
}) {
  // Set when the trigger is gone by the time the dialog closes: after a
  // withdrawal, or after a refusal (an administrator decided first).
  const triggerGone = useRef(false);
  const { course } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: withdraw,
    reset,
    isPending,
    isSuccess,
    isError,
    error,
  } = useMutation(course.withdrawFromReview.mutationOptions());

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: course.view.queryKey({ courseId }),
    });
    void queryClient.invalidateQueries({
      queryKey: course.reviewHistory.queryKey({ courseId }),
    });
  };

  return (
    <>
      <AlertDialog
        open={open}
        onOpenChange={(nextOpen) => {
          onOpenChange(nextOpen);
          if (nextOpen) {
            triggerGone.current = false;
            reset();
          }
        }}
      >
        <AlertDialogContent
          className="sm:max-w-md"
          onCloseAutoFocus={(event) => {
            // The trigger is replaced with the actions of the new state, which
            // take focus instead of <body>.
            if (triggerGone.current) {
              event.preventDefault();
              document.getElementById('course-actions')?.focus();
            } else {
              event.preventDefault();
              returnFocusTo.current?.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Withdraw from review</AlertDialogTitle>
            <AlertDialogDescription>
              The administrators stop reviewing the course and it goes back to a
              draft. You can submit it again when you are ready.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {isError && (
            <ErrorAlert type="error" header="Couldn't withdraw the course">
              {apiErrorMessage(error)}
            </ErrorAlert>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <PendingButton
              type="button"
              pending={isPending}
              pendingLabel="Withdrawing…"
              onClick={async () => {
                try {
                  await withdraw({ courseId });
                } catch {
                  // Shown in the dialog, which stays open. A refusal means an
                  // administrator decided first: show the outcome behind it.
                  triggerGone.current = true;
                  refresh();
                  return;
                }
                triggerGone.current = true;
                onOpenChange(false);
                refresh();
              }}
            >
              Withdraw from review
            </PendingButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <StatusMessage message={isSuccess ? 'Withdrawn from review.' : null} />
    </>
  );
}

function PublishCourseDialog({
  courseId,
  title,
}: {
  courseId: string;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const published = useRef(false);
  const { course } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: publishCourse,
    reset: resetPublishCourse,
    isPending,
    isError,
    error,
  } = useMutation(course.publish.mutationOptions());

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          resetPublishCourse();
        }
      }}
    >
      <AlertDialogTrigger asChild>
        <Button type="button">
          <Send /> Publish
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(event) => {
          // Publishing removes this dialog's trigger, so the course's heading
          // takes focus instead of <body>.
          if (published.current) {
            event.preventDefault();
            document.querySelector<HTMLElement>('h1')?.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Publish course</AlertDialogTitle>
          <AlertDialogDescription>
            Students will be able to see "{title}" and everything in it. After
            this, removing a module, lesson or content item archives it instead
            of deleting it, and new content stays hidden until you publish it.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {isError && (
          <ErrorAlert type="error" header="Couldn't publish the course">
            {apiErrorMessage(error)}
          </ErrorAlert>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <PendingButton
            type="button"
            pending={isPending}
            pendingLabel="Publishing…"
            onClick={async () => {
              try {
                await publishCourse({ courseId });
              } catch {
                // Surfaced via the error above; keep the dialog open.
                return;
              }
              published.current = true;
              setOpen(false);
              void queryClient.invalidateQueries({
                queryKey: course.view.queryKey({ courseId }),
              });
            }}
          >
            Publish
          </PendingButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RestoreCourseButton({ courseId }: { courseId: string }) {
  const { course } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: restoreCourse,
    isPending,
    isError,
    error,
  } = useMutation(course.restore.mutationOptions());

  return (
    <div className="space-y-2">
      <PendingButton
        type="button"
        variant="outline"
        pending={isPending}
        pendingLabel="Restoring…"
        onClick={async () => {
          try {
            await restoreCourse({ courseId });
          } catch {
            // Surfaced via the error below.
            return;
          }
          void queryClient.invalidateQueries({
            queryKey: course.view.queryKey({ courseId }),
          });
        }}
      >
        <RotateCcw /> Restore
      </PendingButton>
      {isError && (
        <ErrorAlert type="error" header="Couldn't restore the course">
          {apiErrorMessage(error)}
        </ErrorAlert>
      )}
    </div>
  );
}
