/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@discava/common-shadcn/components/ui/dialog';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useAdminApi } from '../../../api';

// The most the API accepts (core-table's COURSE_REVIEW_MESSAGE_MAX).
const FEEDBACK_MAX = 5000;

// Sends the course back to its instructors with feedback. Asks before
// throwing away typed text. A failed request, a CONFLICT included, stays in
// the dialog with the text kept, and the course is read again.
export function RequestChangesDialog({
  courseId,
  open,
  onClose,
  onCloseAutoFocus,
  onSent,
}: {
  courseId: string;
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onSent: () => void;
}) {
  const trpc = useAdminApi();
  const queryClient = useQueryClient();
  const requestChanges = useMutation(
    trpc.course.requestChanges.mutationOptions(),
  );
  const [feedback, setFeedback] = useState('');
  const [invalid, setInvalid] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);

  const close = () => {
    requestChanges.reset();
    setFeedback('');
    setInvalid(undefined);
    onClose();
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty: feedback.length > 0,
    discard: close,
  });

  const submit = async () => {
    if (requestChanges.isPending) {
      return;
    }
    const trimmed = feedback.trim();
    const problem =
      trimmed.length === 0
        ? 'Say what the instructors need to change'
        : trimmed.length > FEEDBACK_MAX
          ? `Keep the feedback to ${FEEDBACK_MAX.toLocaleString()} characters or fewer`
          : undefined;
    setInvalid(problem);
    if (problem) {
      field.current?.focus();
      return;
    }
    try {
      const updated = await requestChanges.mutateAsync({
        courseId,
        feedback: trimmed,
      });
      queryClient.setQueryData(trpc.course.get.queryKey({ courseId }), updated);
    } catch {
      // Shown in the dialog; what was typed stays.
      void queryClient.invalidateQueries(
        trpc.course.get.queryFilter({ courseId }),
      );
      return;
    } finally {
      void queryClient.invalidateQueries(trpc.course.list.pathFilter());
      void queryClient.invalidateQueries(trpc.course.queueSummary.pathFilter());
    }
    onSent();
    close();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          requestClose();
        }
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        {...contentProps}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          field.current?.focus();
        }}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>Request changes</DialogTitle>
          <DialogDescription>
            The course goes back to draft and its instructors receive your
            feedback. They can edit it and submit it again.
          </DialogDescription>
        </DialogHeader>
        {requestChanges.isError && (
          <ErrorAlert type="error" header="Couldn't request changes">
            {apiErrorMessage(requestChanges.error)}
          </ErrorAlert>
        )}
        <form
          noValidate
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Label htmlFor="request-changes-feedback">Feedback</Label>
          <Textarea
            id="request-changes-feedback"
            ref={field}
            value={feedback}
            onChange={(event) => {
              setFeedback(event.target.value);
              setInvalid(undefined);
            }}
            // The field grows with its text; capped so Send stays on a phone screen
            // with 5,000 characters in it.
            className="max-h-[40svh] min-h-32 resize-y overflow-y-auto [overflow-wrap:anywhere]"
            aria-invalid={invalid !== undefined}
            aria-describedby={`request-changes-count${invalid ? ' request-changes-error' : ''}`}
          />
          {invalid && (
            <p id="request-changes-error" className="text-xs text-destructive">
              {invalid}
            </p>
          )}
          <p
            id="request-changes-count"
            className="text-right text-xs text-muted-foreground"
          >
            {`${feedback.length.toLocaleString()} / ${FEEDBACK_MAX.toLocaleString()} characters`}
          </p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={requestChanges.isPending}
            pendingLabel="Sending…"
            onClick={() => void submit()}
          >
            Send feedback
          </PendingButton>
        </DialogFooter>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
