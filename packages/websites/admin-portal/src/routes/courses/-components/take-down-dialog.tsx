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
const REASON_MAX = 5000;

// Takes the course down with a reason for its instructors. Asks before
// throwing away typed text. A failed request, a CONFLICT included, stays in
// the dialog with the text kept, and the course is read again.
export function TakeDownDialog({
  courseId,
  open,
  onClose,
  onCloseAutoFocus,
  onTakenDown,
}: {
  courseId: string;
  open: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onTakenDown: () => void;
}) {
  const trpc = useAdminApi();
  const queryClient = useQueryClient();
  const takeDown = useMutation(trpc.course.takeDown.mutationOptions());
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState<string>();
  const field = useRef<HTMLTextAreaElement>(null);

  const close = () => {
    takeDown.reset();
    setReason('');
    setInvalid(undefined);
    onClose();
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty: reason.length > 0,
    discard: close,
  });

  const submit = async () => {
    if (takeDown.isPending) {
      return;
    }
    const trimmed = reason.trim();
    const problem =
      trimmed.length === 0
        ? 'Say why the course is being taken down'
        : trimmed.length > REASON_MAX
          ? `Keep the reason to ${REASON_MAX.toLocaleString()} characters or fewer`
          : undefined;
    setInvalid(problem);
    if (problem) {
      field.current?.focus();
      return;
    }
    try {
      const updated = await takeDown.mutateAsync({
        courseId,
        reason: trimmed,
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
    onTakenDown();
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
          <DialogTitle>Take down this course</DialogTitle>
          <DialogDescription>
            The course is archived: learners can no longer find or buy it, and
            enrolled learners can read it but not make progress. Its instructors
            are told your reason, can edit it and submit it for review again.
          </DialogDescription>
        </DialogHeader>
        {takeDown.isError && (
          <ErrorAlert type="error" header="Couldn't take the course down">
            {apiErrorMessage(takeDown.error)}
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
          <Label htmlFor="take-down-reason">Reason</Label>
          <Textarea
            id="take-down-reason"
            ref={field}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setInvalid(undefined);
            }}
            // The field grows with its text; capped so the button stays on a phone screen
            // with 5,000 characters in it.
            className="max-h-[40svh] min-h-32 resize-y overflow-y-auto [overflow-wrap:anywhere]"
            aria-invalid={invalid !== undefined}
            aria-describedby={`take-down-count${invalid ? ' take-down-error' : ''}`}
          />
          {invalid && (
            <p id="take-down-error" className="text-xs text-destructive">
              {invalid}
            </p>
          )}
          <p
            id="take-down-count"
            className="text-right text-xs text-muted-foreground"
          >
            {`${reason.length.toLocaleString()} / ${REASON_MAX.toLocaleString()} characters`}
          </p>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={takeDown.isPending}
            pendingLabel="Taking down…"
            onClick={() => void submit()}
          >
            Take down course
          </PendingButton>
        </DialogFooter>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
