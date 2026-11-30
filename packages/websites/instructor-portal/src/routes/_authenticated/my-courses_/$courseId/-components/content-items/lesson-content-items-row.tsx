/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Badge } from '@discava/common-shadcn/components/ui/badge';
import { Button } from '@discava/common-shadcn/components/ui/button';
import { cn } from '@discava/common-shadcn/lib/utils';
import { fileKind, formatFileSize } from '@discava/common-web-utils/file-size';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  ListChecks,
  Paperclip,
  PencilLine,
  Video,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../api';
import { HiddenBadge } from '../hidden-badge';
import { DragHandle, ROW_CONTROLS, SortableList } from '../sortable-list';
import { ContentItemVisibilityButton } from '../visibility-buttons';
import { AttachLessonFileDialog } from './attach-lesson-file-dialog';
import {
  AttachLessonVideoDialog,
  RemoveLessonVideoButton,
} from './attach-lesson-video-dialog';
import {
  EditLessonTextDialog,
  RemoveLessonTextButton,
} from './edit-lesson-text-dialog';
import { QuizBuilderDialog } from './quiz/quiz-builder-dialog';
import { VideoCaptionsDialog } from './video-captions-dialog';
import { VideoQuestionsDialog } from './video-questions/video-questions-dialog';
import type { VideoItem } from './video-questions/video-questions-form';

export type ContentItem = {
  contentItemId: string;
  type: string;
  title: string;
  description?: string;
  body?: string;
  status: string;
  // A video's version students keep playing while it's replaced (#209).
  previousS3Key?: string;
  // A video's automatic captioning, and how many tracks it has.
  captionsStatus?: 'pending' | 'ready' | 'failed';
  captionTrackCount?: number;
  visibility: 'hidden' | 'visible';
  studentActivityCount?: number;
  // A quiz's questions, to show how many it has.
  questions?: unknown[];
  // A video's answer key, to preview its questions.
  answerKey?: VideoItem['answerKey'];
  // A file item's file (#102).
  fileName?: string;
  fileSize?: number;
  // An upload assignment's grading and deadline (#102).
  maxPoints?: number;
  dueAt?: string;
};

// Whether students (and the questions editor) can play the video: it's
// ready, or still being replaced over a version that plays.
const isPlayable = (item: ContentItem) =>
  item.status === 'ready' || Boolean(item.previousS3Key);

// What the video row says about a video's captions.
const captionsLabel = (item: ContentItem) => {
  if (item.captionsStatus === 'pending') {
    return 'Captions: generating';
  }
  if (item.captionsStatus === 'failed' && !item.captionTrackCount) {
    return 'Captions: failed';
  }
  return item.captionTrackCount || item.captionsStatus === 'ready'
    ? 'Captions: ready'
    : 'Captions: none';
};

const ROW_CLASS =
  'group/resource flex flex-wrap items-center gap-2 border-l px-3 py-2 transition-colors hover:bg-muted/50';

export function LessonContentItemsRow({
  courseId,
  moduleId,
  lessonId,
  contentItems,
  archive,
  readOnly = false,
  draft = false,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentItems: ContentItem[];
  // Whether removing a content item archives it (any course but a draft).
  archive: boolean;
  // An archived course can't be edited: no add, edit or remove controls.
  readOnly?: boolean;
  // A draft isn't open to students yet, which changes what Publish/Hide mean.
  draft?: boolean;
}) {
  const { course, contentItem } = useInstructorApi();
  const queryClient = useQueryClient();
  const reorder = useMutation(contentItem.reorder.mutationOptions());

  const refreshCourse = () =>
    queryClient.invalidateQueries({
      queryKey: course.view.queryKey({ courseId }),
    });

  // The item just removed and the row that takes focus after it. Removing the
  // second-to-last item redraws the one left (the list stops being sortable),
  // which takes focus away from it, so once the reloaded course no longer has
  // the item, focus goes to that row again, or to the lesson if none is left.
  const listRef = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<{
    contentItemId: string;
    neighbourId?: string;
  }>();
  useEffect(() => {
    if (
      !removed ||
      contentItems.some((item) => item.contentItemId === removed.contentItemId)
    ) {
      return;
    }
    setRemoved(undefined);
    if (document.activeElement && document.activeElement !== document.body) {
      return;
    }
    const row = removed.neighbourId
      ? listRef.current?.querySelector(
          `[data-content-row="${CSS.escape(removed.neighbourId)}"]`,
        )
      : undefined;
    (
      row?.querySelector<HTMLElement>(ROW_CONTROLS) ??
      listRef.current
        ?.closest('article')
        ?.querySelector<HTMLElement>('button, a[href]')
    )?.focus();
  }, [removed, contentItems]);
  const onRemoved = (contentItemId: string) => () => {
    const index = contentItems.findIndex(
      (item) => item.contentItemId === contentItemId,
    );
    setRemoved({
      contentItemId,
      neighbourId: (contentItems[index + 1] ?? contentItems[index - 1])
        ?.contentItemId,
    });
  };

  // The row's own content, beside its drag handle.
  const renderItem = (item: ContentItem, handle: ReactNode) =>
    item.type === 'quiz' ? (
      <>
        {handle}
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">
          <ListChecks className="size-3.5" />
        </div>
        <span className="min-w-0 flex-1 basis-32 break-words text-xs font-medium">
          {item.title}
        </span>
        <span className="text-[11px] text-muted-foreground">
          {item.questions?.length ?? 0}{' '}
          {item.questions?.length === 1 ? 'question' : 'questions'}
        </span>
        {item.visibility === 'hidden' && <HiddenBadge />}
        {!readOnly && (
          <>
            <ContentItemVisibilityButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              noun="quiz"
              title={item.title}
              visibility={item.visibility}
              draft={draft}
              className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
            />
            <QuizBuilderDialog
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={`Edit ${item.title}`}
                  className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
                >
                  <PencilLine />
                </Button>
              }
            />
            <RemoveLessonTextButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              archive={archive}
              students={item.studentActivityCount}
              noun="quiz"
              onRemoved={onRemoved(item.contentItemId)}
            />
          </>
        )}
      </>
    ) : item.type === 'file' ? (
      <>
        {handle}
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
          <Paperclip className="size-3.5" />
        </div>
        <span className="min-w-0 flex-1 basis-32 break-words text-xs font-medium">
          {item.title}
        </span>
        {item.fileName && (
          <span className="text-[11px] text-muted-foreground">
            {fileKind(item.fileName)}
            {item.fileSize !== undefined &&
              ` · ${formatFileSize(item.fileSize)}`}
          </span>
        )}
        {item.visibility === 'hidden' && <HiddenBadge />}
        {!readOnly && (
          <>
            <ContentItemVisibilityButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              noun="file"
              title={item.title}
              visibility={item.visibility}
              draft={draft}
              className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
            />
            <AttachLessonFileDialog
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              description={item.description}
              fileName={item.fileName}
              fileSize={item.fileSize}
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={`Edit ${item.title}`}
                  className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
                >
                  <PencilLine />
                </Button>
              }
            />
            <RemoveLessonTextButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              archive={archive}
              students={item.studentActivityCount}
              noun="file"
              onRemoved={onRemoved(item.contentItemId)}
            />
          </>
        )}
      </>
    ) : item.type === 'video' ? (
      <>
        {handle}
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
          <Video className="size-3.5" />
        </div>
        <span className="min-w-0 flex-1 basis-32 break-words text-xs font-medium">
          {item.title}
        </span>
        {item.visibility === 'hidden' && <HiddenBadge />}
        {item.status === 'ready' && (
          <Badge variant="outline" className="font-normal">
            {captionsLabel(item)}
          </Badge>
        )}
        {item.status === 'pending' && (
          <Badge variant="outline" className="font-normal">
            Processing…
          </Badge>
        )}
        {item.status === 'failed' && (
          <Badge variant="destructive" className="font-normal">
            Processing failed
          </Badge>
        )}
        <VideoQuestionsDialog
          courseId={courseId}
          moduleId={moduleId}
          lessonId={lessonId}
          contentItemId={item.contentItemId}
          title={item.title}
          trigger={
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={
                item.questions?.length
                  ? `Questions (${item.questions.length}) for ${item.title}`
                  : `Questions for ${item.title}`
              }
              disabled={!isPlayable(item)}
              className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
            >
              {item.questions?.length
                ? `Questions (${item.questions.length})`
                : 'Questions'}
            </Button>
          }
        />
        {!readOnly && (
          <>
            {item.status === 'ready' && (
              <VideoCaptionsDialog
                courseId={courseId}
                moduleId={moduleId}
                lessonId={lessonId}
                contentItemId={item.contentItemId}
                title={item.title}
                trigger={
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    aria-label={`Captions for ${item.title}`}
                    className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
                  >
                    Captions
                  </Button>
                }
              />
            )}
            <ContentItemVisibilityButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              noun="video"
              title={item.title}
              visibility={item.visibility}
              draft={draft}
              className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
            />
            <AttachLessonVideoDialog
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              description={item.description}
              status={item.status}
              hasPreviousVersion={Boolean(item.previousS3Key)}
              savedQuestions={
                item.answerKey
                  ? {
                      questions: item.questions as VideoItem['questions'],
                      answerKey: item.answerKey,
                    }
                  : undefined
              }
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={`Edit ${item.title}`}
                  className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
                >
                  <PencilLine />
                </Button>
              }
            />
            <RemoveLessonVideoButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              students={item.studentActivityCount}
              archive={archive}
            />
          </>
        )}
      </>
    ) : (
      <>
        {handle}
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
          <FileText className="size-3.5" />
        </div>
        <span className="min-w-0 flex-1 basis-32 break-words text-xs font-medium">
          {item.title}
        </span>
        {item.visibility === 'hidden' && <HiddenBadge />}
        {!readOnly && (
          <>
            <ContentItemVisibilityButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              noun="text"
              title={item.title}
              visibility={item.visibility}
              draft={draft}
              className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
            />
            <EditLessonTextDialog
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              description={item.description}
              body={item.body}
              trigger={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={`Edit ${item.title}`}
                  className="transition-opacity sm:opacity-0 sm:group-hover/resource:opacity-100 focus-visible:opacity-100"
                >
                  <PencilLine />
                </Button>
              }
            />
            <RemoveLessonTextButton
              courseId={courseId}
              moduleId={moduleId}
              lessonId={lessonId}
              contentItemId={item.contentItemId}
              title={item.title}
              students={item.studentActivityCount}
              archive={archive}
              onRemoved={onRemoved(item.contentItemId)}
            />
          </>
        )}
      </>
    );

  return (
    <div ref={listRef} className="bg-muted/15 pb-3 pl-12 pr-4 sm:pl-24 sm:pr-5">
      <SortableList
        items={contentItems}
        getId={(item) => item.contentItemId}
        getTitle={(item) => item.title}
        sortable={!readOnly}
        // The course reloads either way; a CONFLICT means the lesson changed
        // under the editor.
        save={(contentItemIds) =>
          reorder
            .mutateAsync({ courseId, moduleId, lessonId, contentItemIds })
            .finally(() => void refreshCourse())
        }
        errorHeader="Couldn't reorder the content"
        conflictMessage="This lesson changed while you were reordering it. It has been reloaded, so try again."
        errorClassName="border-l px-3 pt-2"
        renderItem={(item, _index, row) => (
          <div
            ref={row?.ref}
            data-content-row={item.contentItemId}
            className={cn(
              ROW_CLASS,
              row?.isDragging && 'relative z-10 bg-background shadow-md',
            )}
          >
            {renderItem(
              item,
              row && (
                <DragHandle
                  row={row}
                  title={item.title}
                  size="xs"
                  className="-ml-1"
                />
              ),
            )}
          </div>
        )}
      />
      {!readOnly && (
        <div className="flex flex-wrap gap-2 border-l px-3 pt-2">
          <AttachLessonVideoDialog
            courseId={courseId}
            moduleId={moduleId}
            lessonId={lessonId}
            trigger={
              <Button variant="outline" size="sm" type="button">
                <Video /> Video
              </Button>
            }
          />
          <EditLessonTextDialog
            courseId={courseId}
            moduleId={moduleId}
            lessonId={lessonId}
            trigger={
              <Button variant="outline" size="sm" type="button">
                <FileText /> Text
              </Button>
            }
          />
          <QuizBuilderDialog
            courseId={courseId}
            moduleId={moduleId}
            lessonId={lessonId}
            trigger={
              <Button variant="outline" size="sm" type="button">
                <ListChecks /> Quiz
              </Button>
            }
          />
          <AttachLessonFileDialog
            courseId={courseId}
            moduleId={moduleId}
            lessonId={lessonId}
            trigger={
              <Button variant="outline" size="sm" type="button">
                <Paperclip /> File
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}
