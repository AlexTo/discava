/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';

/**
 * What a student needs besides completing the course to get a certificate:
 * passing every quiz that has a pass mark, and having every graded assignment
 * returned with at least a set percentage of its points. It shows the saved
 * values; a failed save puts the checkbox back. A click that lands while a
 * save is in flight (a checkbox pressed right after the percentage field lost
 * focus) is applied once that save succeeds, not dropped; so is every other
 * click made during the same save, in the order they were made.
 */
export function CourseCertificateCriteria({
  courseId,
  certificatesEnabled,
  requireQuizPass,
  minUploadScorePercent,
}: {
  courseId: string;
  certificatesEnabled: boolean;
  requireQuizPass: boolean;
  minUploadScorePercent?: number;
}) {
  const { course } = useInstructorApi();
  const queryClient = useQueryClient();
  // What the checkbox shows while a save is in flight; the saved value
  // otherwise.
  const [pending, setPending] = useState<boolean>();
  const { mutateAsync, reset, isError, error } = useMutation(
    course.setCertificateCriteria.mutationOptions(),
  );
  const checked = pending ?? requireQuizPass;
  // Clicks made while a save is in flight, oldest first, one per checkbox: a
  // second click on the same box undoes the first, so both are dropped.
  const queued = useRef<{ key: string; run: () => Promise<void> }[]>([]);
  const enqueue = (key: string, run: () => Promise<void>) => {
    queued.current = queued.current.some((item) => item.key === key)
      ? queued.current.filter((item) => item.key !== key)
      : [...queued.current, { key, run }];
  };
  // The quiz requirement as last saved. A click queued behind a quiz save
  // keeps the props of the render it was made in, so it reads this instead of
  // sending the old value back.
  const quizSaved = useRef(requireQuizPass);
  if (pending === undefined) {
    quizSaved.current = requireQuizPass;
  }

  // The graded-assignments criterion: on while a percentage is stored. The
  // field holds what is typed; it is saved when it loses focus.
  const [uploadPending, setUploadPending] = useState<boolean>();
  const uploadChecked = uploadPending ?? minUploadScorePercent !== undefined;
  const [percentText, setPercentText] = useState<string>();
  const [percentError, setPercentError] = useState<string>();
  const [saved, setSaved] = useState<string | null>(null);
  const percentErrorId = `certificate-upload-score-error-${courseId}`;
  const percentValue = percentText ?? String(minUploadScorePercent ?? 60);

  const parsePercent = (text: string) => {
    const n = Number(text);
    return text.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 100
      ? n
      : undefined;
  };
  // Runs the oldest click made during the save that just succeeded; its own
  // save then runs the next one.
  const runQueued = async () => {
    const [next, ...rest] = queued.current;
    queued.current = rest;
    await next?.run();
  };
  const saveUpload = async (value: number | null) => {
    reset();
    setSaved(null);
    setPercentError(undefined);
    setUploadPending(value !== null);
    try {
      await mutateAsync({
        courseId,
        requireQuizPass: quizSaved.current,
        minUploadScorePercent: value,
      });
      await queryClient.invalidateQueries({
        queryKey: course.view.queryKey({ courseId }),
      });
    } catch {
      // Surfaced via the error below; the control goes back to what's saved,
      // and what was typed in the score field stays.
      queued.current = [];
      setUploadPending(undefined);
      return;
    }
    setUploadPending(undefined);
    setPercentText(undefined);
    setSaved('Saved the certificate criteria');
    await runQueued();
  };
  const applyToggleUpload = async () => {
    const value = uploadChecked ? null : parsePercent(percentValue);
    if (!uploadChecked && value === undefined) {
      setPercentError('Enter a whole number from 1 to 100.');
      // Nothing was saved, so nothing else will run what is queued behind it.
      await runQueued();
      return;
    }
    await saveUpload(value ?? null);
  };
  const toggleUpload = async () => {
    if (busy) {
      enqueue('upload', applyToggleUpload);
      return;
    }
    await applyToggleUpload();
  };
  const commitPercent = async () => {
    if (busy || !uploadChecked || percentText === undefined) {
      return;
    }
    const value = parsePercent(percentText);
    if (value === undefined) {
      setPercentError('Enter a whole number from 1 to 100.');
    } else if (value === minUploadScorePercent) {
      setPercentText(undefined);
      setPercentError(undefined);
    } else {
      await saveUpload(value);
    }
  };
  const busy = pending !== undefined || uploadPending !== undefined;

  const applyChange = async () => {
    reset();
    setSaved(null);
    setPending(!checked);
    try {
      await mutateAsync({ courseId, requireQuizPass: !checked });
      await queryClient.invalidateQueries({
        queryKey: course.view.queryKey({ courseId }),
      });
      quizSaved.current = !checked;
      setSaved('Saved the certificate criteria');
    } catch {
      // Surfaced via the error below; the checkbox goes back to what's saved.
      queued.current = [];
    } finally {
      setPending(undefined);
    }
    await runQueued();
  };
  const change = async () => {
    if (busy) {
      enqueue('quiz', applyChange);
      return;
    }
    await applyChange();
  };

  return (
    <div className="space-y-2">
      <StatusMessage message={saved} />
      <div className="text-sm" aria-busy={busy}>
        <label className="flex items-start gap-3 font-medium leading-5">
          <input
            type="checkbox"
            id={`certificate-quiz-pass-${courseId}`}
            checked={checked}
            disabled={!certificatesEnabled}
            onChange={change}
            className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50"
          />
          Require passing every quiz
        </label>
        <p className="ml-7 text-muted-foreground">
          Quizzes with a pass mark of 0% don't count. Applies to students who
          don't have a certificate yet; certificates already issued are not
          affected. Students who qualify after this change get their certificate
          automatically.
        </p>
      </div>
      <div className="text-sm" aria-busy={busy}>
        <div className="flex flex-wrap items-center gap-x-2">
          <label className="flex items-start gap-3 font-medium leading-5">
            <input
              type="checkbox"
              id={`certificate-upload-score-${courseId}`}
              checked={uploadChecked}
              disabled={!certificatesEnabled}
              onChange={toggleUpload}
              className="mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50"
            />
            Require graded assignments to be returned with at least
          </label>
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            aria-label="Minimum assignment score, percent"
            aria-invalid={percentError !== undefined}
            aria-describedby={percentError ? percentErrorId : undefined}
            className="h-8 w-20"
            value={percentValue}
            disabled={!certificatesEnabled}
            onChange={(event) => {
              if (busy) return;
              setPercentText(event.target.value);
              setPercentError(undefined);
            }}
            onBlur={commitPercent}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                commitPercent();
              }
            }}
          />
          <span className="font-medium">% of its points</span>
        </div>
        {percentError && (
          <p id={percentErrorId} role="alert" className="ml-7 text-destructive">
            {percentError}
          </p>
        )}
        <p className="ml-7 text-muted-foreground">
          Every assignment students can see counts. Work that is waiting to be
          graded, or was returned with fewer points, does not meet it until it
          is returned with enough.
        </p>
      </div>
      {isError && (
        <ErrorAlert
          type="error"
          header="Couldn't change the certificate criteria"
        >
          {apiErrorMessage(error)}
        </ErrorAlert>
      )}
    </div>
  );
}
