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
import { useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';

// Draft: Publish, or Submit for review when the stage requires it. Waiting
// for review: when it was submitted. Taken down: Submit for review. Archived:
// Restore. A published course has none.
export function CourseStatusActions({
  courseId,
  title,
  review,
}: {
  courseId: string;
  title: string;
  review: {
    state: 'draft' | 'in_review' | 'published' | 'taken_down' | 'archived';
    required: boolean;
    submittedAt?: string;
  };
}) {
  switch (review.state) {
    case 'draft':
      return review.required ? (
        <SubmitForReviewDialog courseId={courseId} />
      ) : (
        <PublishCourseDialog courseId={courseId} title={title} />
      );
    case 'taken_down':
      return <SubmitForReviewDialog courseId={courseId} />;
    case 'in_review':
      return (
        <p className="text-sm text-muted-foreground">
          {review.submittedAt
            ? `Waiting for review since ${new Date(
                review.submittedAt,
              ).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
            : 'Waiting for review'}
        </p>
      );
    case 'archived':
      return <RestoreCourseButton courseId={courseId} />;
    case 'published':
      return null;
  }
}

function SubmitForReviewDialog({ courseId }: { courseId: string }) {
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
          <Button type="button">Submit for review</Button>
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
            <AlertDialogTitle>Submit for review</AlertDialogTitle>
            <AlertDialogDescription>
              An administrator checks your course before learners can see it.
              You can keep editing while you wait. The course needs at least one
              visible content item before it can be submitted.
            </AlertDialogDescription>
          </AlertDialogHeader>

          {isError && (
            <ErrorAlert type="error" header="Couldn't submit the course">
              {apiErrorMessage(error)}
            </ErrorAlert>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <PendingButton
              type="button"
              pending={isPending}
              pendingLabel="Submitting…"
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
              }}
            >
              Submit for review
            </PendingButton>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <StatusMessage message={isSuccess ? 'Submitted for review.' : null} />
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
