/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@discava/common-shadcn/components/ui/alert-dialog';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useCoreApi, useInstructorApi } from '../../../../../../api';
import type { LessonRef } from './lessons';

export interface PostRef extends LessonRef {
  threadId: string;
  postId: string;
}

interface PostAction {
  mutate: (ref: PostRef) => void;
  isPending: boolean;
  /** The post the running (or last) call was for. */
  variables: PostRef | undefined;
}

// The action is running on this post, not on another row's.
export const runningOn = (action: PostAction, postId: string) =>
  action.isPending && action.variables?.postId === postId;

// Spelled out so the declaration emit doesn't have to name the API router's
// inferred types.
export interface Moderation {
  hide: PostAction;
  unhide: PostAction;
  remove: PostAction;
  dismissReports: PostAction;
  busy: boolean;
}

// Hide, unhide, delete and dismiss reports. Whatever changes refreshes the
// queues and the open threads and lists, which are core-api's.
export type ModerationAction = 'hide' | 'unhide' | 'remove' | 'dismissReports';

// `onDone` runs once an action and the refresh it triggers have finished.
export function useModeration(
  onError: (error: unknown) => void,
  onDone?: (action: ModerationAction, ref: PostRef) => void,
): Moderation {
  const instructorApi = useInstructorApi();
  const coreApi = useCoreApi();
  const queryClient = useQueryClient();
  const settings = (action: ModerationAction) => ({
    onSuccess: async (_data: unknown, ref: PostRef) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: instructorApi.discussion.pathKey(),
        }),
        queryClient.invalidateQueries({
          queryKey: coreApi.discussion.pathKey(),
        }),
      ]);
      onDone?.(action, ref);
    },
    onError,
  });
  const hide = useMutation(
    instructorApi.discussion.hide.mutationOptions(settings('hide')),
  );
  const unhide = useMutation(
    instructorApi.discussion.unhide.mutationOptions(settings('unhide')),
  );
  const remove = useMutation(
    instructorApi.discussion.remove.mutationOptions(settings('remove')),
  );
  const dismissReports = useMutation(
    instructorApi.discussion.dismissReports.mutationOptions(
      settings('dismissReports'),
    ),
  );
  return {
    hide,
    unhide,
    remove,
    dismissReports,
    busy:
      hide.isPending ||
      unhide.isPending ||
      remove.isPending ||
      dismissReports.isPending,
  };
}

// "Delete" with a confirmation naming what is deleted.
export function DeletePostButton({
  kind,
  pending,
  busy,
  onConfirm,
}: {
  kind: 'question' | 'reply';
  /** This post's delete is running. */
  pending: boolean;
  /** Another action on the post is running. */
  busy: boolean;
  onConfirm: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Opened from state, so Radix has no trigger to return focus to.
  const { onCloseAutoFocus } = useReturnFocus(open);
  return (
    <>
      <PendingButton
        type="button"
        size="sm"
        variant="outline"
        pending={pending}
        pendingLabel="Deleting…"
        aria-disabled={busy || undefined}
        onClick={() => {
          if (!busy) {
            setOpen(true);
          }
        }}
      >
        Delete
      </PendingButton>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this {kind}?</AlertDialogTitle>
            <AlertDialogDescription>
              {kind === 'question'
                ? 'The question is deleted for everyone, and so is its accepted answer. This cannot be undone.'
                : 'The reply is deleted for everyone. This cannot be undone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onConfirm}>
              Delete {kind}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
