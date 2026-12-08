/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { RichTextView } from '@discava/common-shadcn/components/rich-text-view';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@discava/common-shadcn/components/ui/item';
import { Progress } from '@discava/common-shadcn/components/ui/progress';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { fileKind, formatFileSize } from '@discava/common-web-utils/file-size';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Paperclip } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useCoreApi } from '../../../../api';
import {
  awaitProgressRecalculation,
  errorCode,
  type PlayerItem,
} from '../../../../hooks/use-course-player';
import { AssignmentFeedback } from './assignment-feedback';

// What a submission may be, as core-api allows it (LESSON_FILE_TYPES, which
// the portal can't import: it's server code): one file of at most 100 MB.
const ALLOWED_EXTENSIONS = [
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'odt',
  'ods',
  'odp',
  'txt',
  'csv',
  'md',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'zip',
];
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const LIMITS = `One file, up to 100 MB. Allowed: ${ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(', ')}`;

type AssignmentPlayerItem = Extract<PlayerItem, { type: 'assignment' }>;

// fetch() exposes no upload progress; XMLHttpRequest does. The headers are
// the ones the upload URL was signed with.
export const putFileWithProgress = (
  uploadUrl: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (percent: number) => void,
) =>
  new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error('Failed to upload the file'));
    xhr.onerror = () => reject(new Error('Failed to upload the file'));
    xhr.send(file);
  });

// Why a file can't be attached, before anything is uploaded.
const refusalFor = (file: File): string | undefined => {
  const dot = file.name.lastIndexOf('.');
  const extension = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    return `${file.name} can't be attached (type)`;
  }
  if (file.size === 0) {
    return `${file.name} is empty`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `${file.name} is over 100 MB`;
  }
  return undefined;
};

const when = (iso: string) => new Date(iso).toLocaleString();

type Failure =
  | { kind: 'conflict' }
  | { kind: 'unavailable' }
  | { kind: 'failed'; message: string };

// An upload assignment (#102): its instructions, due date and limits, and a
// form to submit one file, and to replace it with another until the work is
// returned. core-api stores it with the submission and marks the item done in
// the same transaction.
export function AssignmentItem({
  item,
  done,
  readOnly,
  reviewer = false,
  upload = putFileWithProgress,
}: {
  item: AssignmentPlayerItem;
  done: boolean;
  // The course is archived: nothing can be submitted.
  readOnly: boolean;
  // An administrator reviewing the course has no submission to read.
  reviewer?: boolean;
  // Stands in for the browser's upload in tests.
  upload?: typeof putFileWithProgress;
}) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const resubmitRef = useRef<HTMLButtonElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const sent = useRef(false);
  const missingFileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [refusal, setRefusal] = useState<string>();
  // Submit was pressed with no file chosen.
  const [missingFile, setMissingFile] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'uploading' | 'submitting'>(
    'idle',
  );
  const [percent, setPercent] = useState(0);
  const [failure, setFailure] = useState<Failure>();
  // Replacing the current file, rather than just showing it.
  const [resubmitting, setResubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>();
  const getUploadUrl = useMutation(trpc.assignment.uploadUrl.mutationOptions());
  const submit = useMutation(trpc.assignment.submit.mutationOptions());

  const { courseId, moduleId, lessonId, contentItemId } = item;
  const ref = { courseId, moduleId, lessonId, contentItemId };
  const submissionKey = trpc.assignment.mySubmission.queryKey(ref);
  const { data: submission } = useQuery(
    trpc.assignment.mySubmission.queryOptions(ref, { enabled: !reviewer }),
  );
  const locked = submission?.status === 'returned';
  const requested = submission?.status === 'resubmission_requested';
  // Newest first. A returned or requested state shows the latest round in
  // full; otherwise (submitted again) every round stays under "Earlier
  // feedback", so a request is not lost once the student resubmits.
  const rounds = submission?.feedback ?? [];
  const showsLatest = requested || locked;
  const latestFeedback = showsLatest ? rounds[0] : undefined;
  const earlierFeedback = showsLatest ? rounds.slice(1) : rounds;
  const amended = submission?.feedback.some(
    (round) => round.kind === 'amended',
  );
  const busy = phase !== 'idle';
  // A submit replaces the form with Resubmit, so focus goes there rather than
  // to <body> when the Submit button was removed.
  useEffect(() => {
    if (phase !== 'idle' || !sent.current) return;
    if (document.activeElement === document.body && resubmitRef.current) {
      resubmitRef.current.focus();
      sent.current = false;
    }
  }, [phase, submission]);
  const pastDue =
    item.dueAt !== undefined && Date.now() > Date.parse(item.dueAt);

  const choose = (chosen: File | undefined) => {
    setFailure(undefined);
    if (!chosen) {
      return;
    }
    setMissingFile(false);
    const reason = refusalFor(chosen);
    setRefusal(reason);
    setFile(reason ? null : chosen);
  };

  // The stored submission, read afresh; undefined when it can't be read.
  const reread = async () => {
    try {
      return await queryClient.fetchQuery({
        ...trpc.assignment.mySubmission.queryOptions(ref),
        staleTime: 0,
      });
    } catch {
      return undefined;
    }
  };

  // Links last minutes, so each click asks for a fresh one, then the browser
  // goes to it. Only the caller's own file can be asked for.
  const download = async () => {
    setDownloadError(undefined);
    setDownloading(true);
    try {
      const { url } = await queryClient.fetchQuery({
        ...trpc.assignment.submissionFileUrl.queryOptions(ref),
        staleTime: 0,
      });
      window.location.href = url;
    } catch (error) {
      setDownloadError(error);
    } finally {
      setDownloading(false);
    }
  };

  const send = async () => {
    if (!file) {
      setMissingFile(true);
      chooseRef.current?.focus();
      return;
    }
    sent.current = true;
    setFailure(undefined);
    setPercent(0);
    // The version the form was showing: what a failed submit is compared to.
    const loadedVersion = submission?.version;
    let submitted = false;
    try {
      setPhase('uploading');
      const target = await getUploadUrl.mutateAsync({
        ...ref,
        fileName: file.name,
        fileSize: file.size,
      });
      await upload(target.uploadUrl, target.headers, file, setPercent);
      setPhase('submitting');
      submitted = true;
      const result = await submit.mutateAsync({
        ...ref,
        objectKey: target.objectKey,
        fileName: file.name,
      });
      // The rounds of feedback are the instructor's, so a submit keeps them.
      queryClient.setQueryData(submissionKey, (previous) => ({
        ...result,
        feedback: previous?.feedback ?? [],
      }));
      setFile(null);
      setResubmitting(false);
      // The submission also completed the item; progress follows once
      // recalculation has run, which the player waits for (#237).
      void queryClient.invalidateQueries({
        queryKey: trpc.course.myItemCompletions.queryKey({ courseId }),
      });
      awaitProgressRecalculation(queryClient, trpc, courseId);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'NOT_FOUND') {
        void queryClient.invalidateQueries({
          queryKey: trpc.course.view.queryKey({ courseId }),
        });
        setFailure({ kind: 'unavailable' });
      } else {
        // After a failed submit the answer may have been lost with the
        // response, so read what is stored before saying anything. A
        // submission the form didn't know of, or a higher version, means the
        // file did go through. CONFLICT and the refusals are answers: the
        // request did not commit, so only the record is refreshed.
        const answered =
          code === 'CONFLICT' ||
          code === 'PRECONDITION_FAILED' ||
          code === 'BAD_REQUEST';
        const stored = submitted ? await reread() : undefined;
        if (
          !answered &&
          stored &&
          (loadedVersion === undefined || stored.version > loadedVersion)
        ) {
          setFile(null);
          setResubmitting(false);
          void queryClient.invalidateQueries({
            queryKey: trpc.course.myItemCompletions.queryKey({ courseId }),
          });
          awaitProgressRecalculation(queryClient, trpc, courseId);
        } else if (code === 'CONFLICT') {
          setFailure({ kind: 'conflict' });
        } else {
          setFailure({
            kind: 'failed',
            message:
              code === 'PRECONDITION_FAILED' || code === 'BAD_REQUEST'
                ? apiErrorMessage(error)
                : 'Something went wrong and your work was not submitted',
          });
        }
      }
    } finally {
      setPhase('idle');
    }
  };

  return (
    <div className="space-y-4">
      <RichTextView value={item.body} className="prose-base" />
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
        {item.dueAt ? (
          <div className="flex gap-1.5">
            <dt>Due</dt>
            <dd>{when(item.dueAt)}</dd>
          </div>
        ) : null}
        <div className="flex gap-1.5">
          <dt>Maximum points</dt>
          <dd>{item.maxPoints}</dd>
        </div>
      </dl>
      <p className="text-sm text-muted-foreground">{LIMITS}</p>

      {/* Progress and errors are announced to assistive technology. */}
      <div role="status" aria-live="polite" className="space-y-3">
        {submission ? (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <CircleCheck className="size-4 text-emerald-600" aria-hidden />
              Submitted {when(submission.submittedAt)}
              <span className="text-muted-foreground">
                Version {submission.version}
              </span>
              {submission.late ? (
                <Badge variant="destructive">Late</Badge>
              ) : null}
            </p>
            <Item variant="outline">
              <ItemMedia variant="icon">
                <Paperclip />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{submission.file.fileName}</ItemTitle>
                <ItemDescription>
                  {fileKind(submission.file.fileName)} ·{' '}
                  {formatFileSize(submission.file.fileSize)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <PendingButton
                  type="button"
                  pending={downloading}
                  pendingLabel="Preparing…"
                  onClick={() => void download()}
                >
                  Download
                </PendingButton>
              </ItemActions>
            </Item>
            {downloadError ? (
              <ErrorAlert type="error" header="Couldn't download this file">
                {errorCode(downloadError) === 'NOT_FOUND'
                  ? 'This submission is not available'
                  : apiErrorMessage(downloadError)}
              </ErrorAlert>
            ) : null}
            {requested ? (
              <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950">
                <p className="text-sm font-medium">
                  Your instructor asked you to resubmit
                </p>
                {latestFeedback?.feedback ? (
                  <RichTextView value={latestFeedback.feedback} />
                ) : null}
              </div>
            ) : null}
            {locked ? (
              <div className="space-y-2">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="font-medium">Returned</span>
                  {submission.grade ? (
                    <span className="font-medium">
                      {submission.grade.points} / {submission.grade.pointsOutOf}
                    </span>
                  ) : null}
                  {submission.grade ? (
                    <span className="text-muted-foreground">
                      Returned {when(submission.grade.returnedAt)}
                    </span>
                  ) : null}
                  {submission.grade && amended ? (
                    <span className="text-muted-foreground">
                      updated {when(submission.grade.gradedAt)}
                    </span>
                  ) : null}
                </p>
                {latestFeedback?.feedback ? (
                  <RichTextView value={latestFeedback.feedback} />
                ) : null}
                <p className="text-sm text-muted-foreground">
                  This submission has been returned and can't be changed
                </p>
              </div>
            ) : null}
            <AssignmentFeedback rounds={earlierFeedback} />
          </div>
        ) : done ? (
          <p className="text-sm font-medium">
            You've submitted your work for this assignment.
          </p>
        ) : null}
        {phase === 'uploading' ? (
          <div className="space-y-1">
            <p className="text-sm">Uploading {file?.name}…</p>
            <Progress value={percent} aria-label={`Uploading, ${percent}%`} />
          </div>
        ) : null}
        {phase === 'submitting' ? (
          <p className="text-sm">Submitting your work…</p>
        ) : null}
      </div>

      {readOnly ? (
        <ErrorAlert
          header={
            reviewer
              ? 'You are reviewing this course'
              : 'This course is archived'
          }
        >
          {reviewer
            ? 'Work can’t be submitted while reviewing.'
            : 'Work can no longer be submitted.'}
        </ErrorAlert>
      ) : locked ? null : submission && !resubmitting && !requested ? (
        <Button
          ref={resubmitRef}
          type="button"
          variant="outline"
          onClick={() => {
            setFailure(undefined);
            setResubmitting(true);
          }}
        >
          Resubmit
        </Button>
      ) : !submission && done ? null : (
        <div className="space-y-3">
          {pastDue ? (
            <ErrorAlert header="This assignment is past due">
              This assignment is past due. Late work is accepted and marked
              late.
            </ErrorAlert>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={inputRef}
              type="file"
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose file"
              accept={ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(',')}
              disabled={busy}
              onChange={(event) => {
                choose(event.target.files?.[0]);
                // So the same file can be chosen again.
                event.target.value = '';
              }}
            />
            <PendingButton
              ref={chooseRef}
              type="button"
              variant="outline"
              pending={busy}
              pendingLabel="Choose file"
              aria-invalid={missingFile || undefined}
              aria-describedby={missingFile ? missingFileId : undefined}
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </PendingButton>
            {file ? (
              <span className="flex items-center gap-2 text-sm">
                <Paperclip className="size-4" aria-hidden />
                {file.name} ({formatFileSize(file.size)})
                <PendingButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  pending={busy}
                  pendingLabel="Remove"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => {
                    setFile(null);
                    chooseRef.current?.focus();
                  }}
                >
                  Remove
                </PendingButton>
              </span>
            ) : null}
          </div>
          {missingFile ? (
            <p
              id={missingFileId}
              role="alert"
              className="text-sm text-destructive"
            >
              Choose a file to submit
            </p>
          ) : null}
          {refusal ? (
            <p role="alert" className="text-sm text-destructive">
              {refusal}
            </p>
          ) : null}

          {failure?.kind === 'conflict' ? (
            <ErrorAlert type="error" header="Not submitted">
              Your submission changed while you were sending it. Try again
            </ErrorAlert>
          ) : null}
          {failure?.kind === 'unavailable' ? (
            <ErrorAlert type="error" header="Not submitted">
              This assignment is no longer available.
            </ErrorAlert>
          ) : null}
          {failure?.kind === 'failed' ? (
            <ErrorAlert type="error" header="Not submitted">
              {failure.message}
              {submission ? (
                <>
                  <br />
                  Your earlier submission is unchanged
                </>
              ) : null}
            </ErrorAlert>
          ) : null}

          <div className="flex gap-2">
            <PendingButton
              type="button"
              pending={busy}
              pendingLabel="Submitting…"
              aria-disabled={failure?.kind === 'unavailable'}
              onClick={() => {
                if (failure?.kind !== 'unavailable') void send();
              }}
            >
              {failure ? 'Try again' : 'Submit'}
            </PendingButton>
          </div>
        </div>
      )}
    </div>
  );
}
