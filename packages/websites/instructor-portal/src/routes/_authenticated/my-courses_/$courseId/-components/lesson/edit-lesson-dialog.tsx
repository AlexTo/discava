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
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@discava/common-shadcn/components/ui/dialog';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useForm, useStore } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { z } from 'zod';
import { useInstructorApi } from '../../../../../../api';

const lessonFormSchema = z.object({
  title: z.string().trim().min(1, 'Lesson title is required').max(200),
  description: z.string(),
});

export function EditLessonDialog({
  courseId,
  moduleId,
  lessonId,
  title,
  description,
  trigger,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  title: string;
  description?: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { course, lesson } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: updateLesson,
    reset: resetUpdateLesson,
    isError,
    error,
  } = useMutation(lesson.update.mutationOptions());

  const formRef = useRef<HTMLFormElement>(null);

  const form = useForm({
    defaultValues: { title, description: description ?? '' },
    validators: { onChange: lessonFormSchema },
    onSubmit: async ({ value }) => {
      try {
        await updateLesson({
          courseId,
          moduleId,
          lessonId,
          title: value.title.trim(),
          description: value.description,
        });
      } catch {
        // Surfaced via the error below; keep the dialog open.
        return;
      }
      setOpen(false);
      form.reset({ ...value, title: value.title.trim() });
      void queryClient.invalidateQueries({
        queryKey: course.view.queryKey({ courseId }),
      });
    },
  });

  const dirty = useStore(form.store, (state) => state.isDirty);
  const close = () => {
    setOpen(false);
    form.reset();
    resetUpdateLesson();
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty,
    discard: close,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => (nextOpen ? setOpen(true) : requestClose())}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md" {...contentProps}>
        <DialogHeader>
          <DialogTitle>Edit lesson</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Update the title and description students see for this lesson.
          </p>
        </DialogHeader>

        <form
          ref={formRef}
          noValidate
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void form
              .handleSubmit()
              .then(() => focusFirstInvalid(formRef.current));
          }}
        >
          {isError && (
            <ErrorAlert type="error" header="Couldn't update the lesson">
              {apiErrorMessage(error)}
            </ErrorAlert>
          )}

          <form.Field name="title">
            {({ name, state, handleBlur, handleChange }) => {
              const error = state.meta.errors[0];
              return (
                <div className="space-y-2">
                  <Label htmlFor={name}>Lesson title</Label>
                  <Input
                    id={name}
                    name={name}
                    value={state.value}
                    onBlur={handleBlur}
                    onChange={(event) => handleChange(event.target.value)}
                    placeholder="e.g. Welcome and course overview"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${name}-error` : undefined}
                    autoFocus
                  />
                  {error && (
                    <p
                      id={`${name}-error`}
                      className="text-xs text-destructive"
                    >
                      {error.message}
                    </p>
                  )}
                </div>
              );
            }}
          </form.Field>

          <form.Field name="description">
            {({ name, state, handleBlur, handleChange }) => (
              <div className="space-y-2">
                <Label htmlFor={name}>Description</Label>
                <Textarea
                  id={name}
                  name={name}
                  value={state.value}
                  onBlur={handleBlur}
                  onChange={(event) => handleChange(event.target.value)}
                  placeholder="What students will read or do in this lesson"
                  rows={6}
                />
              </div>
            )}
          </form.Field>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <form.Subscribe selector={(state) => state.isSubmitting}>
              {(isSubmitting) => (
                <PendingButton
                  type="submit"
                  pending={isSubmitting}
                  pendingLabel="Saving…"
                >
                  Save changes
                </PendingButton>
              )}
            </form.Subscribe>
          </DialogFooter>
        </form>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
