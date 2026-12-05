/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import {
  DISCUSSION_BODY_MAX,
  DISCUSSION_TITLE_MAX,
  usePostId,
} from '@discava/common-web-utils/discussion';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useCoreApi } from '../../../../../api';

export interface LessonRef {
  courseId: string;
  moduleId: string;
  lessonId: string;
}

// Ask a question about the lesson. An error keeps what was typed.
export function QuestionForm({ lesson }: { lesson: LessonRef }) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const { postId, renew, renewIfTooOld } = usePostId();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [missing, setMissing] = useState(false);

  const ask = useMutation(
    trpc.discussion.ask.mutationOptions({
      onError: renewIfTooOld,
      onSuccess: () => {
        setTitle('');
        setBody('');
        setMissing(false);
        renew();
        void queryClient.invalidateQueries({
          queryKey: trpc.discussion.listQuestions.pathKey(),
        });
      },
    }),
  );
  const noTitle = title.trim() === '';
  const noBody = body.trim() === '';

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (noTitle || noBody) {
          setMissing(true);
          document
            .getElementById(noTitle ? 'question-title' : 'question-body')
            ?.focus();
          return;
        }
        if (!ask.isPending) {
          ask.mutate({ ...lesson, postId: postId(), title, body });
        }
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="question-title">Question title</Label>
        <Input
          id="question-title"
          value={title}
          maxLength={DISCUSSION_TITLE_MAX}
          aria-invalid={missing && noTitle}
          aria-describedby={
            missing && noTitle ? 'question-title-error' : undefined
          }
          onChange={(event) => setTitle(event.target.value)}
        />
        {missing && noTitle ? (
          <p id="question-title-error" className="text-sm text-destructive">
            Give your question a title.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {title.length} / {DISCUSSION_TITLE_MAX}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="question-body">Details</Label>
        <Textarea
          id="question-body"
          value={body}
          rows={4}
          maxLength={DISCUSSION_BODY_MAX}
          aria-invalid={missing && noBody}
          aria-describedby={
            missing && noBody ? 'question-body-error' : undefined
          }
          onChange={(event) => setBody(event.target.value)}
        />
        {missing && noBody ? (
          <p id="question-body-error" className="text-sm text-destructive">
            Describe your question.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {body.length} / {DISCUSSION_BODY_MAX.toLocaleString('en-US')}
        </p>
      </div>
      {ask.isError ? (
        <ErrorAlert type="error" header="Couldn't post your question">
          {apiErrorMessage(ask.error)}
        </ErrorAlert>
      ) : null}
      <PendingButton
        type="submit"
        pending={ask.isPending}
        pendingLabel="Posting…"
      >
        Post question
      </PendingButton>
    </form>
  );
}
