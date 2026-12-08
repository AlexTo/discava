/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  StatusMessage,
  useStatusMessage,
} from '@discava/common-shadcn/components/status-message';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { v7 as uuidv7 } from 'uuid';
import { useInstructorApi } from '../../../../../../api';
import { plainText } from '../content-items/quiz/quiz-form';
import { useReportUnsavedChanges } from '../course/unsaved-changes-context';
import { RichTextEditor } from '../rich-text-editor';

const TITLE_MAX = 120;

// The API's refusal of an id minted too long ago; the next submit mints anew.
const isIdTooOld = (error: unknown) =>
  error instanceof Error &&
  error.message.includes('within the last 10 minutes');

export interface EditableAnnouncement {
  announcementId: string;
  title: string;
  body: string;
  version: number;
}

/**
 * Posts a new announcement, or with `announcement` edits one. The id of a new
 * post is minted when it is submitted and kept across failed attempts, so a
 * retry (or a double click) is the same post; a successful post, or one the API
 * refuses for the id's age, drops it so the next submit mints a new one. The API
 * only takes ids under 10 minutes old, so the form can't mint one on mount.
 */
export function AnnouncementForm({
  courseId,
  announcement,
  onDone,
}: {
  courseId: string;
  /** Set to edit this announcement; omitted to post a new one. */
  announcement?: EditableAnnouncement;
  /** Called after a save or a reload, and by Cancel, in edit mode. */
  onDone?: () => void;
}) {
  const [title, setTitle] = useState(announcement?.title ?? '');
  const [body, setBody] = useState(announcement?.body);
  const announcementIdRef = useRef<string | null>(null);
  // Remounts the editor, which reads its value only once, after a post.
  const [editorKey, setEditorKey] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useStatusMessage();
  const titleRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Set by a submit with problems; the errors then follow what is typed.
  const [attempted, setAttempted] = useState(false);
  const editing = Boolean(announcement);

  // Edit opens on its title field.
  useEffect(() => {
    if (editing) {
      titleRef.current?.focus();
    }
  }, [editing]);
  const trpc = useInstructorApi();
  const queryClient = useQueryClient();
  const create = useMutation(trpc.announcement.create.mutationOptions());
  const update = useMutation(trpc.announcement.update.mutationOptions());
  const mutation = announcement ? update : create;

  useReportUnsavedChanges(
    announcement
      ? `announcement-${announcement.announcementId}`
      : 'announcement-new',
    title.trim() !== (announcement?.title ?? '') || body !== announcement?.body,
  );

  const titleError =
    attempted && title.trim().length === 0 ? 'Title is required' : undefined;
  // A cleared editor still holds a document, just one with no text.
  const bodyMissing = !body || !plainText(body);
  const bodyError =
    attempted && bodyMissing ? 'Announcement text is required' : undefined;

  const refreshList = () =>
    queryClient.invalidateQueries(trpc.announcement.list.pathFilter());

  const handleSave = async () => {
    if (mutation.isPending) {
      return;
    }
    if (title.trim().length === 0 || !body || bodyMissing) {
      setAttempted(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    setConflict(false);
    try {
      if (announcement) {
        await update.mutateAsync({
          courseId,
          announcementId: announcement.announcementId,
          version: announcement.version,
          title: title.trim(),
          body,
        });
      } else {
        announcementIdRef.current ??= uuidv7();
        await create.mutateAsync({
          courseId,
          announcementId: announcementIdRef.current,
          title: title.trim(),
          body,
        });
        setTitle('');
        setAttempted(false);
        setBody(undefined);
        setEditorKey((key) => key + 1);
        announcementIdRef.current = null;
        create.reset();
        setStatus('Announcement posted');
        titleRef.current?.focus();
      }
    } catch (error) {
      const code = (error as { data?: { code?: string } }).data?.code;
      if (code === 'BAD_REQUEST' && isIdTooOld(error)) {
        announcementIdRef.current = null;
      }
      setConflict(code === 'CONFLICT' && Boolean(announcement));
      return;
    }
    await refreshList();
    onDone?.();
  };

  const idPrefix = announcement ? `edit-${announcement.announcementId}` : 'new';

  return (
    <form
      ref={formRef}
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSave();
      }}
    >
      {mutation.isError && (
        <ErrorAlert
          type="error"
          header={
            announcement
              ? "Couldn't save the changes"
              : "Couldn't post the announcement"
          }
        >
          <div className="space-y-2">
            <p>{apiErrorMessage(mutation.error)}</p>
            {conflict && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={async () => {
                  await refreshList();
                  onDone?.();
                }}
              >
                Reload
              </Button>
            )}
          </div>
        </ErrorAlert>
      )}

      <div className="space-y-2">
        <div className="flex items-baseline justify-between">
          <Label htmlFor={`${idPrefix}-announcement-title`}>Title</Label>
          <span
            className="text-xs text-muted-foreground"
            aria-live="polite"
          >{`${title.length}/${TITLE_MAX}`}</span>
        </div>
        <Input
          ref={titleRef}
          id={`${idPrefix}-announcement-title`}
          value={title}
          maxLength={TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={Boolean(titleError)}
          aria-describedby={titleError ? `${idPrefix}-title-error` : undefined}
        />
        {titleError && (
          <p
            id={`${idPrefix}-title-error`}
            className="text-xs text-destructive"
          >
            {titleError}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <RichTextEditor
          key={editorKey}
          value={body}
          onChange={setBody}
          ariaLabel="Announcement text"
          invalid={Boolean(bodyError)}
          describedBy={bodyError ? `${idPrefix}-body-error` : undefined}
        />
        {bodyError && (
          <p id={`${idPrefix}-body-error`} className="text-xs text-destructive">
            {bodyError}
          </p>
        )}
        {!announcement && (
          <p className="text-xs text-muted-foreground">
            Posting notifies the students enrolled in this course.
          </p>
        )}
      </div>

      {!announcement && <StatusMessage {...status} />}

      <div className="flex justify-end gap-2">
        {announcement && (
          <Button type="button" variant="outline" onClick={() => onDone?.()}>
            Cancel
          </Button>
        )}
        <PendingButton
          type="submit"
          pending={mutation.isPending}
          pendingLabel={announcement ? 'Saving…' : 'Posting…'}
        >
          {announcement ? 'Save changes' : 'Post announcement'}
        </PendingButton>
      </div>
    </form>
  );
}
