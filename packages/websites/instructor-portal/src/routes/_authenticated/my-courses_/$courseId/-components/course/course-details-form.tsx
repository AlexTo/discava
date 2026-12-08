/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { useReportUnsavedChanges } from './unsaved-changes-context';

const TITLE_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 2000;

/**
 * The course's title and summary. Saving sends both, so a cleared summary is
 * removed from the course; a blank title is refused before it is sent.
 */
export function CourseDetailsForm({
  courseId,
  title: savedTitle,
  description: savedDescription,
  readOnly,
}: {
  courseId: string;
  title: string;
  description?: string;
  readOnly?: boolean;
}) {
  const trpc = useInstructorApi();
  const queryClient = useQueryClient();
  const save = useMutation(trpc.course.update.mutationOptions());

  const [title, setTitle] = useState(savedTitle);
  const [description, setDescription] = useState(savedDescription ?? '');
  const [saved, setSaved] = useState(false);
  const [titleError, setTitleError] = useState<string>();

  useReportUnsavedChanges(
    'details',
    !readOnly &&
      (title.trim() !== savedTitle ||
        description.trim() !== (savedDescription ?? '').trim()),
  );

  const edited = () => {
    setSaved(false);
    setTitleError(undefined);
    save.reset();
  };

  const handleSave = async () => {
    if (title.trim() === '') {
      setTitleError('Enter a title');
      return;
    }
    setSaved(false);
    try {
      await save.mutateAsync({
        courseId,
        title: title.trim(),
        description: description.trim(),
      });
    } catch {
      // Shown below from the mutation's error.
      return;
    }
    // The form now shows what was stored.
    setTitle(title.trim());
    setDescription(description.trim());
    setSaved(true);
    await queryClient.invalidateQueries({
      queryKey: trpc.course.view.queryKey({ courseId }),
    });
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
    >
      {save.isError && (
        <ErrorAlert type="error" header="Couldn't save the course details">
          {apiErrorMessage(save.error)}
        </ErrorAlert>
      )}
      <div className="space-y-2">
        <Label htmlFor="course-title">Course title</Label>
        <Input
          id="course-title"
          value={title}
          maxLength={TITLE_MAX_LENGTH}
          disabled={readOnly}
          aria-invalid={titleError ? true : undefined}
          aria-describedby={titleError ? 'course-title-error' : undefined}
          onChange={(event) => {
            setTitle(event.target.value);
            edited();
          }}
        />
        {titleError && (
          <p
            id="course-title-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {titleError}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="course-description">Course summary</Label>
        <Textarea
          id="course-description"
          rows={4}
          value={description}
          maxLength={DESCRIPTION_MAX_LENGTH}
          disabled={readOnly}
          onChange={(event) => {
            setDescription(event.target.value);
            edited();
          }}
        />
      </div>
      {!readOnly && (
        <div className="flex items-center gap-3">
          <PendingButton
            type="submit"
            pending={save.isPending}
            pendingLabel="Saving…"
          >
            Save course details
          </PendingButton>
          <StatusMessage message={saved ? 'Saved' : null} />
        </div>
      )}
    </form>
  );
}
