/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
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
import { Button } from '@discava/common-shadcn/components/ui/button';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Skeleton } from '@discava/common-shadcn/components/ui/skeleton';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { PostCard } from '@discava/common-shadcn/discussion/post-card';
import { useReturnFocus } from '@discava/common-shadcn/hooks/use-return-focus';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import {
  DISCUSSION_BODY_MAX,
  usePostId,
} from '@discava/common-web-utils/discussion';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useCoreApi } from '../../../../../api';
import { useFocusNewItems } from '../../../../../hooks/use-focus-new-items';
import type { LessonRef } from './question-form';

interface Post {
  postId: string;
  threadId: string;
  kind: 'question' | 'reply';
  state: 'shown' | 'hidden' | 'deleted';
  authorName?: string;
  authorIsInstructor?: boolean;
  title?: string;
  body?: string;
  createdAt?: string;
  voteCount?: number;
  upvotedByMe?: boolean;
  mine?: boolean;
}

// The buttons under one shown post. An archived course keeps only Delete.
function PostControls({
  lesson,
  post,
  readOnly,
  canAccept,
  accepted,
  onError,
  onRemoving,
  onRemoved,
}: {
  lesson: LessonRef;
  post: Post;
  readOnly: boolean;
  canAccept: boolean;
  accepted: boolean;
  onError: (error: unknown) => void;
  // Called as the delete is confirmed, and once it has gone through. The post's
  // controls are gone by then, so the thread view moves focus.
  onRemoving: (postId: string) => void;
  onRemoved: (postId: string) => void;
}) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const [reported, setReported] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // The dialog has no trigger, so Cancel, Escape or a failed delete return
  // focus to Delete.
  const { onCloseAutoFocus } = useReturnFocus(confirmingDelete);
  const ref = { ...lesson, threadId: post.threadId, postId: post.postId };
  const settings = {
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: trpc.discussion.thread.pathKey(),
        }),
        queryClient.invalidateQueries({
          queryKey: trpc.discussion.listQuestions.pathKey(),
        }),
      ]),
    onError,
  };
  const vote = useMutation(trpc.discussion.vote.mutationOptions(settings));
  const accept = useMutation(trpc.discussion.accept.mutationOptions(settings));
  const removeOwn = useMutation(
    trpc.discussion.removeOwn.mutationOptions({
      ...settings,
      onSuccess: async () => {
        await settings.onSuccess();
        onRemoved(post.postId);
      },
    }),
  );
  const report = useMutation(
    trpc.discussion.report.mutationOptions({
      onSuccess: () => setReported(true),
      onError,
    }),
  );
  const busy =
    vote.isPending ||
    accept.isPending ||
    removeOwn.isPending ||
    report.isPending;
  const noun = post.kind === 'question' ? 'question' : 'reply';

  return (
    <div className="flex flex-wrap gap-2">
      {!post.mine && !readOnly ? (
        <>
          <PendingButton
            type="button"
            size="sm"
            variant="outline"
            pending={busy}
            pendingLabel={post.upvotedByMe ? 'Remove upvote' : 'Upvote'}
            onClick={() => vote.mutate({ ...ref, voted: !post.upvotedByMe })}
          >
            {post.upvotedByMe ? 'Remove upvote' : 'Upvote'}
          </PendingButton>
          <PendingButton
            type="button"
            size="sm"
            variant="outline"
            pending={busy}
            pendingLabel={reported ? 'Reported' : 'Report'}
            aria-disabled={reported}
            onClick={() => {
              if (!reported) report.mutate(ref);
            }}
          >
            {reported ? 'Reported' : 'Report'}
          </PendingButton>
        </>
      ) : null}
      {canAccept ? (
        <PendingButton
          type="button"
          size="sm"
          variant="outline"
          pending={busy}
          pendingLabel={accepted ? 'Remove answer' : 'Mark as answer'}
          onClick={() =>
            accept.mutate({
              ...lesson,
              threadId: post.threadId,
              postId: accepted ? null : post.postId,
            })
          }
        >
          {accepted ? 'Remove answer' : 'Mark as answer'}
        </PendingButton>
      ) : null}
      {post.mine ? (
        <>
          <PendingButton
            type="button"
            size="sm"
            variant="outline"
            pending={busy}
            pendingLabel="Delete"
            onClick={() => setConfirmingDelete(true)}
          >
            Delete
          </PendingButton>
          <AlertDialog
            open={confirmingDelete}
            onOpenChange={setConfirmingDelete}
          >
            <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete your {noun}?</AlertDialogTitle>
                <AlertDialogDescription>
                  {post.kind === 'question'
                    ? 'Your question will be deleted, and so will its accepted answer. This cannot be undone.'
                    : 'Your reply will be deleted. This cannot be undone.'}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => {
                    onRemoving(post.postId);
                    removeOwn.mutate(ref);
                  }}
                >
                  Delete {noun}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      ) : null}
    </div>
  );
}

// Reply to the question. An error keeps what was typed.
function ReplyForm({
  lesson,
  threadId,
}: {
  lesson: LessonRef;
  threadId: string;
}) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const { postId, renew, renewIfTooOld } = usePostId();
  const [body, setBody] = useState('');
  const [missing, setMissing] = useState(false);
  const reply = useMutation(
    trpc.discussion.reply.mutationOptions({
      onError: renewIfTooOld,
      onSuccess: () => {
        setBody('');
        setMissing(false);
        renew();
        void queryClient.invalidateQueries({
          queryKey: trpc.discussion.thread.pathKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: trpc.discussion.listQuestions.pathKey(),
        });
      },
    }),
  );
  const empty = body.trim() === '';

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (empty) {
          setMissing(true);
          document.getElementById('reply-body')?.focus();
          return;
        }
        if (!reply.isPending) {
          reply.mutate({ ...lesson, threadId, postId: postId(), body });
        }
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="reply-body">Your reply</Label>
        <Textarea
          id="reply-body"
          value={body}
          rows={3}
          maxLength={DISCUSSION_BODY_MAX}
          aria-invalid={missing && empty}
          aria-describedby={missing && empty ? 'reply-body-error' : undefined}
          onChange={(event) => setBody(event.target.value)}
        />
        {missing && empty ? (
          <p id="reply-body-error" className="text-sm text-destructive">
            Write your reply before posting it.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {body.length} / {DISCUSSION_BODY_MAX.toLocaleString('en-US')}
        </p>
      </div>
      {reply.isError ? (
        <ErrorAlert type="error" header="Couldn't post your reply">
          {apiErrorMessage(reply.error)}
        </ErrorAlert>
      ) : null}
      <PendingButton
        type="submit"
        pending={reply.isPending}
        pendingLabel="Posting…"
      >
        Post reply
      </PendingButton>
    </form>
  );
}

// One question with its replies, oldest first, the accepted answer above them
// and not repeated.
export function ThreadView({
  lesson,
  threadId,
  readOnly,
  onBack,
}: {
  lesson: LessonRef;
  threadId: string;
  readOnly: boolean;
  onBack: () => void;
}) {
  const trpc = useCoreApi();
  const [actionError, setActionError] = useState<unknown>();
  const titleRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const listEl = useRef<HTMLUListElement | null>(null);
  const focusedOnOpen = useRef(false);
  // The post being deleted, the reply after it, and a counter that wakes the
  // effect below once the delete has gone through.
  const removal = useRef<{ postId: string; nextId?: string } | undefined>(
    undefined,
  );
  const [removedCount, setRemovedCount] = useState(0);
  const threadQuery = useInfiniteQuery(
    trpc.discussion.thread.infiniteQueryOptions(
      { ...lesson, threadId },
      { getNextPageParam: (lastPage) => lastPage.cursor ?? undefined },
    ),
  );
  const { list, onLoadMore } = useFocusNewItems<HTMLUListElement>(
    threadQuery.data?.pages.reduce((n, page) => n + page.replies.length, 0) ??
      0,
    threadQuery.isFetchingNextPage,
  );

  // Opening the thread moves focus to its question, or to Back when the
  // question didn't load.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the load settles
  useEffect(() => {
    if (threadQuery.isPending || focusedOnOpen.current) return;
    focusedOnOpen.current = true;
    (titleRef.current ?? backRef.current)?.focus();
  }, [threadQuery.isPending]);

  // After a delete goes through: focus the reply that followed it, else the
  // reply field, else the question; a deleted question leaves Back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on a removal and on new data
  useEffect(() => {
    const removed = removal.current;
    const data = threadQuery.data;
    if (!removed || removedCount === 0 || !data) return;
    const { question, accepted } = data.pages[0];
    const all = [question, accepted, ...data.pages.flatMap((p) => p.replies)];
    if (all.find((p) => p?.postId === removed.postId)?.state === 'shown') {
      return;
    }
    removal.current = undefined;
    if (removed.postId === question.postId) {
      backRef.current?.focus();
      return;
    }
    const next = removed.nextId
      ? listEl.current?.querySelector<HTMLElement>(
          `[data-post-id="${removed.nextId}"]`,
        )
      : null;
    const target =
      next?.querySelector<HTMLElement>('button') ??
      document.getElementById('reply-body') ??
      titleRef.current;
    target?.focus();
  }, [removedCount, threadQuery.data]);

  const back = (
    <Button
      ref={backRef}
      type="button"
      variant="outline"
      size="sm"
      onClick={onBack}
    >
      Back to questions
    </Button>
  );

  if (threadQuery.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading question">
        {back}
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (threadQuery.isError) {
    return (
      <div className="space-y-3">
        {back}
        <ErrorAlert type="error" header="Couldn't load the question">
          {apiErrorMessage(threadQuery.error)}
          <Button
            className="mt-2"
            size="sm"
            variant="outline"
            onClick={() => threadQuery.refetch()}
          >
            Try again
          </Button>
        </ErrorAlert>
      </div>
    );
  }

  const { question, accepted } = threadQuery.data.pages[0];
  const replies = threadQuery.data.pages.flatMap((page) => page.replies);
  const open = question.state === 'shown';
  const iAsked = !!question.mine;

  const onRemoving = (postId: string) => {
    const li = listEl.current?.querySelector(`[data-post-id="${postId}"]`);
    const nextId = li?.nextElementSibling?.getAttribute('data-post-id');
    removal.current = { postId, nextId: nextId ?? undefined };
  };
  const onRemoved = () => setRemovedCount((n) => n + 1);

  const post = (reply: Post, isAccepted: boolean) => (
    <PostCard post={reply} action="replied">
      {reply.state === 'shown' ? (
        <PostControls
          lesson={lesson}
          post={reply}
          readOnly={readOnly}
          canAccept={iAsked && !readOnly}
          accepted={isAccepted}
          onError={setActionError}
          onRemoving={onRemoving}
          onRemoved={onRemoved}
        />
      ) : null}
    </PostCard>
  );

  return (
    <div className="space-y-4">
      {back}
      <div ref={titleRef} tabIndex={-1} className="outline-none">
        <PostCard post={question} showTitle action="asked">
          {open ? (
            <PostControls
              lesson={lesson}
              post={question}
              readOnly={readOnly}
              canAccept={false}
              accepted={false}
              onError={setActionError}
              onRemoving={onRemoving}
              onRemoved={onRemoved}
            />
          ) : null}
        </PostCard>
      </div>
      {actionError ? (
        <ErrorAlert type="error" header="That didn't work">
          {apiErrorMessage(actionError)}
        </ErrorAlert>
      ) : null}
      {open ? (
        <>
          {accepted ? (
            <div className="space-y-1 border-l-2 border-emerald-500 pl-3">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Accepted answer
              </p>
              {post(accepted, true)}
            </div>
          ) : null}
          <ul
            ref={(node) => {
              list.current = node;
              listEl.current = node;
            }}
            className="space-y-4 border-t pt-4"
          >
            {replies.map((reply) => (
              <li key={reply.postId} data-post-id={reply.postId}>
                {post(reply, false)}
              </li>
            ))}
          </ul>
          {threadQuery.hasNextPage ? (
            <div className="flex justify-center">
              <PendingButton
                type="button"
                variant="outline"
                pending={threadQuery.isFetchingNextPage}
                pendingLabel="Loading…"
                onClick={() => {
                  onLoadMore();
                  void threadQuery.fetchNextPage();
                }}
              >
                Load more
              </PendingButton>
            </div>
          ) : null}
          {readOnly ? null : <ReplyForm lesson={lesson} threadId={threadId} />}
        </>
      ) : null}
    </div>
  );
}
