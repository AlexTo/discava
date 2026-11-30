/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { HlsVideo } from '@discava/common-shadcn/components/hls-video';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { RichTextView } from '@discava/common-shadcn/components/rich-text-view';
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@discava/common-shadcn/components/ui/item';
import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { fileKind, formatFileSize } from '@discava/common-web-utils/file-size';
import type { PlayerPosition } from '@discava/common-web-utils/video-player';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CircleCheck,
  ClipboardList,
  FileText,
  ListChecks,
  Paperclip,
  Play,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useCoreApi } from '../../../../api';
import {
  errorCode,
  type PlayerItem,
  useCompleteItem,
} from '../../../../hooks/use-course-player';
import { AssignmentItem } from './assignment-item';
import { QuizItem } from './quiz-item';
import { VideoWithQuestions } from './video-questions';

export const ITEM_TYPES = {
  text: { label: 'Reading', icon: FileText },
  video: { label: 'Video', icon: Play },
  quiz: { label: 'Quiz', icon: ListChecks },
  file: { label: 'File', icon: Paperclip },
  assignment: { label: 'Assignment', icon: ClipboardList },
} as const;

// The element id a step in the step bar scrolls to.
export const itemAnchor = (contentItemId: string) => `item-${contentItemId}`;

// A ready video's stream. The URL comes with signed cookies valid for four
// hours, so it isn't refetched on focus or for an hour.
function VideoPlayer({
  item,
  startAt,
}: {
  item: PlayerItem;
  // A moment to open at, from a transcript search result.
  startAt?: number;
}) {
  const trpc = useCoreApi();
  const { courseId, moduleId, lessonId, contentItemId } = item;
  const videoQuery = useQuery(
    trpc.contentItem.videoUrl.queryOptions(
      { courseId, moduleId, lessonId, contentItemId },
      {
        enabled: item.status === 'ready',
        staleTime: 60 * 60 * 1000,
        refetchOnWindowFocus: false,
      },
    ),
  );

  // Remembers where the student got to, to resume there next time. Failing
  // to save is not worth interrupting the lesson for, so errors are ignored.
  // The cached videoUrl response (kept for the signed cookies' sake) holds
  // `resumeAt`, so it follows each save: coming back to the lesson within the
  // cache's life must resume where the student got to, not where they began.
  const queryClient = useQueryClient();
  const savePosition = useMutation(
    trpc.contentItem.saveVideoPosition.mutationOptions({
      onSuccess: (result, { versionId }) => {
        if (!result.saved || result.positionSeconds === undefined) {
          return;
        }
        const { positionSeconds } = result;
        queryClient.setQueryData(
          trpc.contentItem.videoUrl.queryKey({
            courseId,
            moduleId,
            lessonId,
            contentItemId,
          }),
          (cached) =>
            cached && cached.versionId === versionId
              ? { ...cached, resumeAt: positionSeconds }
              : cached,
        );
      },
    }),
  );

  if (item.status === 'pending') {
    return (
      <ErrorAlert header="This video is still processing">
        Check back in a few minutes.
      </ErrorAlert>
    );
  }
  if (item.status === 'failed') {
    return (
      <ErrorAlert type="error" header="This video isn't available">
        Your instructor has been asked to upload it again.
      </ErrorAlert>
    );
  }
  if (videoQuery.isPending) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-xl bg-muted">
        <Spinner />
      </div>
    );
  }
  if (videoQuery.isError) {
    return (
      <ErrorAlert
        type="error"
        header="Couldn't load this video"
        onRetry={() => videoQuery.refetch()}
      >
        {apiErrorMessage(videoQuery.error)}
      </ErrorAlert>
    );
  }
  const video = {
    url: videoQuery.data.url,
    withCredentials: videoQuery.data.withCredentials,
    title: item.title,
    captions: videoQuery.data.captions,
    transcript: true,
    resumeAt: videoQuery.data.resumeAt,
    startAt,
    onPositionChange: (position: PlayerPosition) =>
      savePosition.mutate({
        courseId,
        moduleId,
        lessonId,
        contentItemId,
        versionId: videoQuery.data.versionId,
        ...position,
      }),
    className: 'aspect-video w-full rounded-xl bg-black',
  };
  // A video without questions is requested and rendered as it always was.
  return videoQuery.data.questionCount > 0 ? (
    <VideoWithQuestions item={item} {...video} />
  ) : (
    <HlsVideo {...video} />
  );
}

// A file item's file (#102): what it is, and a Download button. Links last
// minutes, so each click asks for a fresh one, then the browser goes to it;
// the file is stored to download (not open) under its name. Downloading
// doesn't mark it done: the student does that, as for text and video.
function FileDownload({
  item,
}: {
  item: Extract<PlayerItem, { type: 'file' }>;
}) {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const [error, setError] = useState<unknown>();
  const [isFetching, setIsFetching] = useState(false);
  const { courseId, moduleId, lessonId, contentItemId } = item;

  const download = async () => {
    setError(undefined);
    setIsFetching(true);
    try {
      const { url } = await queryClient.fetchQuery({
        ...trpc.contentItem.fileUrl.queryOptions({
          courseId,
          moduleId,
          lessonId,
          contentItemId,
        }),
        staleTime: 0,
      });
      window.location.href = url;
    } catch (failure) {
      setError(failure);
    } finally {
      setIsFetching(false);
    }
  };

  return (
    <div className="space-y-3">
      <Item variant="outline">
        <ItemMedia variant="icon">
          <Paperclip />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{item.fileName}</ItemTitle>
          <ItemDescription>
            {fileKind(item.fileName)} · {formatFileSize(item.fileSize)}
          </ItemDescription>
        </ItemContent>
        <ItemActions>
          <PendingButton
            pending={isFetching}
            pendingLabel="Preparing…"
            onClick={() => void download()}
          >
            Download
          </PendingButton>
        </ItemActions>
      </Item>
      {error ? (
        <ErrorAlert type="error" header="Couldn't download this file">
          {apiErrorMessage(error)}
        </ErrorAlert>
      ) : null}
    </div>
  );
}

// Text, video and file items are done when the student says so, never on
// their own. A quiz completes itself once passed or out of attempts.
function MarkAsDone({
  item,
  done,
  readOnly,
}: {
  item: PlayerItem;
  done: boolean;
  readOnly: boolean;
}) {
  const complete = useCompleteItem(item.courseId);
  // The button goes when the item is done, so focus moves to what replaces it.
  const doneRef = useRef<HTMLSpanElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (done && pressed.current) {
      pressed.current = false;
      doneRef.current?.focus();
    }
  }, [done]);

  if (done) {
    return (
      <span ref={doneRef} tabIndex={-1} className="rounded-md outline-none">
        <Badge
          variant="secondary"
          className="gap-1.5 border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <CircleCheck className="size-3.5" /> Done
        </Badge>
      </span>
    );
  }
  return (
    <div className="flex flex-col items-end gap-2">
      <PendingButton
        variant="outline"
        pending={complete.isPending}
        pendingLabel="Saving…"
        disabled={readOnly}
        onClick={() => {
          pressed.current = true;
          complete.mutate({
            courseId: item.courseId,
            moduleId: item.moduleId,
            lessonId: item.lessonId,
            contentItemId: item.contentItemId,
          });
        }}
      >
        <CircleCheck className="size-4" />
        Mark as done
      </PendingButton>
      {complete.error ? (
        <ErrorAlert type="error" header="Couldn't mark this as done">
          {errorCode(complete.error) === 'NOT_FOUND'
            ? 'This item is no longer available.'
            : apiErrorMessage(complete.error)}
        </ErrorAlert>
      ) : null}
    </div>
  );
}

// One content item of a lesson: its title, its content and, for text, video
// and file items, Mark as done. An upload assignment is done once the student
// has submitted, so it has no Mark as done.
export function ContentItem({
  item,
  done,
  isNew = false,
  readOnly,
  reviewer = false,
  startAt,
}: {
  item: PlayerItem;
  done: boolean;
  // Added since the student completed its lesson.
  isNew?: boolean;
  readOnly: boolean;
  // An administrator reviewing the course: nothing of a learner's own is
  // read or shown.
  reviewer?: boolean;
  // For a video: the second to open at, from a transcript search result.
  startAt?: number;
}) {
  const { label, icon: Icon } = ITEM_TYPES[item.type];
  return (
    <article
      id={itemAnchor(item.contentItemId)}
      aria-labelledby={`${itemAnchor(item.contentItemId)}-title`}
      tabIndex={-1}
      className="scroll-mt-24 space-y-4 focus:outline-none"
    >
      <header>
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Icon className="size-3.5" /> {label}
          {isNew ? <Badge className="ml-1">New</Badge> : null}
        </p>
        <h3
          id={`${itemAnchor(item.contentItemId)}-title`}
          className="mt-1 min-w-0 break-words text-lg font-semibold"
        >
          {item.title}
        </h3>
        {item.description ? (
          <p className="mt-1 text-sm text-muted-foreground">
            {item.description}
          </p>
        ) : null}
      </header>

      {item.type === 'text' ? (
        <RichTextView value={item.body} className="prose-base" />
      ) : null}
      {item.type === 'video' ? (
        <VideoPlayer item={item} startAt={startAt} />
      ) : null}
      {item.type === 'file' ? <FileDownload item={item} /> : null}
      {item.type === 'quiz' ? (
        <QuizItem item={item} readOnly={readOnly} reviewer={reviewer} />
      ) : null}

      {item.type === 'assignment' ? (
        <AssignmentItem
          item={item}
          done={done}
          readOnly={readOnly}
          reviewer={reviewer}
        />
      ) : null}

      {item.type === 'quiz' || item.type === 'assignment' || reviewer ? null : (
        <div className="flex justify-end">
          <MarkAsDone item={item} done={done} readOnly={readOnly} />
        </div>
      )}
    </article>
  );
}
