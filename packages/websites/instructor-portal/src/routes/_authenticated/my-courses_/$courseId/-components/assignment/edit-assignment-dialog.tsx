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
  DialogTrigger,
} from '@discava/common-shadcn/components/ui/dialog';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import {
  dueAtToIso,
  isoToDueAt,
  type UploadAssignmentValues,
  validateUploadAssignment,
} from './assignment-form';
import { UploadAssignmentFields } from './upload-assignment-fields';

// Edits an upload assignment's title, instructions, max points and due date.
// Clearing the due date removes it. The title is the lesson's, so renaming it
// goes through lesson.update.
export function EditAssignmentDialog({
  courseId,
  moduleId,
  lessonId,
  contentItemId,
  title,
  body,
  maxPoints,
  dueAt,
  trigger,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentItemId: string;
  title: string;
  body?: string;
  maxPoints?: number;
  dueAt?: string;
  trigger: ReactNode;
}) {
  const initial = (): UploadAssignmentValues => ({
    title,
    body,
    maxPoints: String(maxPoints ?? ''),
    dueAt: isoToDueAt(dueAt),
  });
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(initial);
  const [showErrors, setShowErrors] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { course, contentItem, lesson } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: updateAssignment,
    reset: resetUpdateAssignment,
    isPending,
    isError,
    error,
  } = useMutation(contentItem.updateAssignment.mutationOptions());
  const {
    mutateAsync: renameLesson,
    reset: resetRenameLesson,
    isPending: isRenaming,
    isError: isRenameError,
    error: renameError,
  } = useMutation(lesson.update.mutationOptions());

  const errors = validateUploadAssignment(values);

  const save = async () => {
    setShowErrors(true);
    if (Object.keys(errors).length > 0 || !values.body) {
      focusFirstInvalid(formRef.current);
      return;
    }
    try {
      await updateAssignment({
        courseId,
        moduleId,
        lessonId,
        contentItemId,
        body: values.body,
        maxPoints: Number(values.maxPoints),
        dueAt: dueAtToIso(values.dueAt) ?? null,
      });
      const newTitle = values.title.trim();
      if (newTitle !== title) {
        await renameLesson({ courseId, moduleId, lessonId, title: newTitle });
      }
    } catch {
      // Surfaced via the error below; keep the dialog open.
      return;
    }
    setOpen(false);
    void queryClient.invalidateQueries({
      queryKey: course.view.queryKey({ courseId }),
    });
  };

  const dirty = JSON.stringify(values) !== JSON.stringify(initial());
  const close = () => {
    setOpen(false);
    setValues(initial());
    setShowErrors(false);
    resetUpdateAssignment();
    resetRenameLesson();
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty,
    discard: close,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setValues(initial());
          setShowErrors(false);
          setOpen(true);
        } else {
          requestClose();
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        {...contentProps}
      >
        <DialogHeader>
          <DialogTitle>Edit assignment</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <form
          ref={formRef}
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {(isError || isRenameError) && (
            <ErrorAlert type="error" header="Couldn't save the assignment">
              {apiErrorMessage(error ?? renameError)}
            </ErrorAlert>
          )}
          <UploadAssignmentFields
            values={values}
            errors={errors}
            showErrors={showErrors}
            withTitle
            onChange={(next) =>
              setValues((current) => ({ ...current, ...next }))
            }
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <PendingButton
              type="submit"
              pending={isPending || isRenaming}
              pendingLabel="Saving…"
            >
              Save
            </PendingButton>
          </DialogFooter>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
