/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { LoadingState } from '@discava/common-shadcn/components/loading-state';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@discava/common-shadcn/components/ui/alert-dialog';
import { Button } from '@discava/common-shadcn/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@discava/common-shadcn/components/ui/dialog';
import { Input } from '@discava/common-shadcn/components/ui/input';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Progress } from '@discava/common-shadcn/components/ui/progress';
import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { cn } from '@discava/common-shadcn/lib/utils';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Upload } from 'lucide-react';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { useInstructorApi } from '../../../../../../api';
import { putFileWithProgress } from '../../../../../../lib/put-file-with-progress';
import { ITEM_BUTTON_FADE, ROW_CONTROLS } from '../sortable-list';
import { studentActivityNote } from '../student-activity';
import type { VideoItem } from './video-questions/video-questions-form';
import {
  savedQuestions,
  VideoQuestionsPreview,
} from './video-questions/video-questions-preview';

export const ACCEPTED_VIDEO_TYPES = {
  'video/mp4': ['.mp4'],
  'video/webm': ['.webm'],
  'video/quicktime': ['.mov'],
};

type PendingUpload = {
  contentItemId: string;
  objectKey: string;
  mimeType: string;
};

export function AttachLessonVideoDialog({
  courseId,
  moduleId,
  lessonId,
  contentItemId,
  title,
  description,
  status,
  hasPreviousVersion = false,
  savedQuestions: saved,
  trigger,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  /** Set when editing an existing video; omitted when attaching a new one. */
  contentItemId?: string;
  title?: string;
  description?: string;
  /** The video's transcode status, if this is an existing video. */
  status?: string;
  /**
   * Whether students still have the version being replaced to play while
   * this one is processing, or after it failed (#209).
   */
  hasPreviousVersion?: boolean;
  /** The video's saved questions, asked in the preview and graded locally. */
  savedQuestions?: VideoItem;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const previewQuestions = useMemo(
    () => (saved ? savedQuestions(saved) : []),
    [saved],
  );
  const [titleValue, setTitleValue] = useState(title ?? '');
  const [descriptionValue, setDescriptionValue] = useState(description ?? '');
  const [pendingUpload, setPendingUpload] = useState<PendingUpload>();
  const [uploadError, setUploadError] = useState<string>();
  // What is missing, shown beside the field once Save is pressed.
  const [problems, setProblems] = useState<{ title?: string; file?: string }>(
    {},
  );
  const contentRef = useRef<HTMLDivElement>(null);
  // Which step failed, for the alert's header.
  const [failedStep, setFailedStep] = useState<'upload' | 'save'>('save');
  const [uploadProgress, setUploadProgress] = useState<number>();
  const isUploading = uploadProgress !== undefined;
  const { course, contentItem } = useInstructorApi();
  const queryClient = useQueryClient();

  const { mutateAsync: createUploadUrl } = useMutation(
    contentItem.createVideoUploadUrl.mutationOptions(),
  );
  const { mutateAsync: createLessonContentItem, isPending: isCreating } =
    useMutation(contentItem.createVideo.mutationOptions());
  const { mutateAsync: updateLessonContentItem, isPending: isUpdating } =
    useMutation(contentItem.updateVideo.mutationOptions());
  const isSaving = isCreating || isUpdating;

  const isPendingTranscode = Boolean(contentItemId) && status === 'pending';
  const isFailedTranscode = Boolean(contentItemId) && status === 'failed';

  const {
    data: video,
    isPending: isLoadingVideo,
    isError: isVideoError,
    refetch: refetchVideo,
  } = useQuery({
    ...contentItem.createVideoUrl.queryOptions({
      courseId,
      moduleId,
      lessonId,
      contentItemId: contentItemId ?? '',
    }),
    enabled:
      open &&
      Boolean(contentItemId) &&
      !pendingUpload &&
      !isPendingTranscode &&
      !isFailedTranscode,
  });

  // Polls course.view so `status` updates once the transcode finishes.
  useQuery({
    ...course.view.queryOptions({ courseId }),
    enabled: open && isPendingTranscode,
    refetchInterval: 3000,
  });

  const invalidateCourse = () =>
    queryClient.invalidateQueries({
      queryKey: course.view.queryKey({ courseId }),
    });

  const uploadFile = async (file: File) => {
    setUploadError(undefined);
    setUploadProgress(0);
    setProblems((current) => ({ ...current, file: undefined }));
    try {
      const {
        contentItemId: newContentItemId,
        uploadUrl,
        objectKey,
      } = await createUploadUrl({
        courseId,
        moduleId,
        lessonId,
        fileName: file.name,
        // Replacing an existing video: reuse its id so the uploaded
        // object's key matches the content item being updated.
        ...(contentItemId && { contentItemId }),
      });

      await putFileWithProgress(
        uploadUrl,
        { 'Content-Type': file.type },
        file,
        setUploadProgress,
        'Failed to upload the video file',
      );

      setPendingUpload({
        contentItemId: newContentItemId,
        objectKey,
        mimeType: file.type,
      });
    } catch (error) {
      setFailedStep('upload');
      setUploadError(apiErrorMessage(error, 'Failed to upload the video'));
    } finally {
      setUploadProgress(undefined);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (acceptedFiles, rejected) => {
      if (rejected.length > 0) {
        setFailedStep('upload');
        setUploadError(
          "That type of file can't be added as a video. Choose an MP4, WebM or MOV file.",
        );
        return;
      }
      const file = acceptedFiles[0];
      if (file) {
        void uploadFile(file);
      }
    },
    multiple: false,
    disabled: isUploading,
    accept: ACCEPTED_VIDEO_TYPES,
  });

  const handleSave = async () => {
    setUploadError(undefined);
    const found = {
      title: titleValue.trim() ? undefined : 'Enter a title.',
      file: isUploading
        ? 'Wait for the upload to finish.'
        : contentItemId || pendingUpload
          ? undefined
          : 'Choose a video file.',
    };
    setProblems(found);
    if (found.title || found.file) {
      focusFirstInvalid(contentRef.current);
      return;
    }
    try {
      if (contentItemId) {
        await updateLessonContentItem({
          courseId,
          moduleId,
          lessonId,
          contentItemId,
          title: titleValue.trim(),
          // Sent even when empty: absent means keep the old one.
          description: descriptionValue,
          ...(pendingUpload && {
            objectKey: pendingUpload.objectKey,
            mimeType: pendingUpload.mimeType,
          }),
        });
      } else if (pendingUpload) {
        await createLessonContentItem({
          courseId,
          moduleId,
          lessonId,
          contentItemId: pendingUpload.contentItemId,
          objectKey: pendingUpload.objectKey,
          mimeType: pendingUpload.mimeType,
          title: titleValue.trim(),
          description: descriptionValue || undefined,
        });
      }
      await invalidateCourse();
      setOpen(false);
    } catch (error) {
      setFailedStep('save');
      setUploadError(apiErrorMessage(error, "Couldn't save the video"));
    }
  };

  // Typed, or an upload finished that Save hasn't attached yet.
  const dirty =
    titleValue !== (title ?? '') ||
    descriptionValue !== (description ?? '') ||
    pendingUpload !== undefined;
  // Starts from what is saved, so each open begins fresh.
  const reset = () => {
    setTitleValue(title ?? '');
    setDescriptionValue(description ?? '');
    setPendingUpload(undefined);
    setUploadError(undefined);
    setProblems({});
  };
  const close = () => {
    setOpen(false);
    reset();
  };
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty,
    discard: close,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          reset();
          setOpen(true);
        } else {
          requestClose();
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        ref={contentRef}
        className="sm:max-w-2xl"
        {...contentProps}
      >
        <DialogHeader>
          <DialogTitle>
            {contentItemId ? 'Edit video' : 'Add video'}
          </DialogTitle>
          <DialogDescription>
            Attach an MP4, WebM, or MOV video for students to watch in this
            lesson.
          </DialogDescription>
        </DialogHeader>

        {uploadError && (
          <ErrorAlert
            type="error"
            header={
              failedStep === 'upload'
                ? "Couldn't upload the video"
                : "Couldn't save the video"
            }
          >
            {uploadError}
          </ErrorAlert>
        )}
        {isVideoError && (
          <ErrorAlert
            type="error"
            header="Couldn't load the video"
            onRetry={() => void refetchVideo()}
          >
            The attached video couldn't be loaded for playback.
          </ErrorAlert>
        )}

        <div className="space-y-2">
          <Label htmlFor="lesson-video-title">Title</Label>
          <Input
            id="lesson-video-title"
            value={titleValue}
            onChange={(event) => {
              setTitleValue(event.target.value);
              setProblems((current) => ({ ...current, title: undefined }));
            }}
            placeholder="e.g. Course overview"
            autoFocus
            aria-invalid={Boolean(problems.title)}
            aria-describedby={
              problems.title ? 'lesson-video-title-error' : undefined
            }
          />
          {problems.title && (
            <p
              id="lesson-video-title-error"
              className="text-sm text-destructive"
            >
              {problems.title}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="lesson-video-description">Description</Label>
          <Textarea
            id="lesson-video-description"
            value={descriptionValue}
            onChange={(event) => setDescriptionValue(event.target.value)}
            placeholder="Optional notes for students"
            rows={3}
          />
        </div>

        {contentItemId &&
          !pendingUpload &&
          (isPendingTranscode ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border py-6">
              <Spinner />
              <p className="text-sm text-muted-foreground">
                Processing video&hellip;
              </p>
              {hasPreviousVersion ? (
                <p className="px-4 text-center text-xs text-muted-foreground">
                  Students still see the previous version until this one is
                  ready.
                </p>
              ) : null}
            </div>
          ) : isFailedTranscode ? (
            <ErrorAlert type="error" header="Video processing failed">
              Something went wrong processing this video.{' '}
              {hasPreviousVersion
                ? 'Students still see the previous version. '
                : ''}
              Drop a new file below to retry.
            </ErrorAlert>
          ) : isLoadingVideo ? (
            <div className="py-6">
              <LoadingState label="Loading the video…" />
            </div>
          ) : (
            video && (
              <VideoQuestionsPreview
                url={video.url}
                withCredentials={video.withCredentials}
                captions={video.captions}
                questions={previewQuestions}
                className="w-full rounded-lg border"
              />
            )
          ))}

        <div
          {...getRootProps({
            role: 'button',
            'aria-label': 'Choose a video file',
            'aria-describedby': problems.file
              ? 'lesson-video-file-error'
              : undefined,
            'data-invalid': problems.file ? 'true' : undefined,
          })}
          className={cn(
            'cursor-pointer rounded-lg border border-dashed bg-muted/50 px-4 py-4 transition hover:border-primary hover:bg-primary/5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30',
            isUploading && 'pointer-events-none opacity-60',
          )}
        >
          <input {...getInputProps()} />
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-secondary p-2 text-secondary-foreground">
              <Upload className="size-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium" role="status">
                {isUploading
                  ? `Uploading… ${uploadProgress}%`
                  : pendingUpload
                    ? 'Video uploaded — click Save to attach it'
                    : contentItemId
                      ? 'Drop a video or click to replace the file'
                      : 'Drop a video or click to browse'}
              </p>
              <p className="text-xs text-muted-foreground">
                {isDragActive
                  ? 'Release to upload'
                  : 'Allowed: .mp4, .webm, .mov'}
              </p>
              {isUploading && (
                <Progress
                  value={uploadProgress}
                  className="h-1.5 bg-muted"
                  aria-label="Upload progress"
                />
              )}
            </div>
          </div>
        </div>
        {problems.file && (
          <p
            id="lesson-video-file-error"
            className="-mt-2 text-sm text-destructive"
          >
            {problems.file}
          </p>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <PendingButton
            type="button"
            pending={isSaving}
            pendingLabel="Saving…"
            onClick={handleSave}
          >
            Save
          </PendingButton>
        </DialogFooter>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Confirms before removing a video from a lesson, same treatment as
 * DeleteLessonDialog/DeleteModuleDialog give lessons and modules.
 */
export function RemoveLessonVideoButton({
  courseId,
  moduleId,
  lessonId,
  contentItemId,
  title,
  archive,
  students = 0,
  onRemoved,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentItemId: string;
  title: string;
  // Outside a draft course, removing archives the video instead: students
  // stop seeing it, but it and their data for it are kept and restorable.
  archive: boolean;
  // How many students have used it, for the warning on archiving.
  students?: number;
  // Called once it's removed, so the list can move focus again after it
  // redraws.
  onRemoved?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where focus goes once the video is gone: the next row's controls, else the
  // previous row's, else the lesson's own.
  const afterRemoval = useRef<HTMLElement | null>(null);
  const { course, contentItem } = useInstructorApi();
  const queryClient = useQueryClient();
  const {
    mutateAsync: removeContentItem,
    reset: resetRemoveContentItem,
    isPending,
    isError,
    error,
  } = useMutation(contentItem.delete.mutationOptions());

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          resetRemoveContentItem();
        }
      }}
    >
      <AlertDialogTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon-sm"
          type="button"
          aria-label={`Remove ${title}`}
          className={cn('-ml-2', ITEM_BUTTON_FADE)}
        >
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(event) => {
          const target = afterRemoval.current;
          afterRemoval.current = null;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {archive ? 'Archive video' : 'Remove video'}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {archive
              ? `Students will no longer see "${title}". Their progress is kept, and the video can be restored.`
              : `Are you sure you want to remove "${title}"? This can't be undone.`}
          </AlertDialogDescription>
          {archive && studentActivityNote({ students }) && (
            <p className="text-sm font-medium text-amber-700 dark:text-amber-400">
              {studentActivityNote({ students })}. Their progress is kept, and
              counts again if it's restored.
            </p>
          )}
        </AlertDialogHeader>

        {isError && (
          <ErrorAlert
            type="error"
            header={
              archive
                ? "Couldn't archive the video"
                : "Couldn't remove the video"
            }
          >
            {apiErrorMessage(error)}
          </ErrorAlert>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <PendingButton
            type="button"
            variant={archive ? 'default' : 'destructive'}
            pending={isPending}
            pendingLabel={archive ? 'Archiving…' : 'Removing…'}
            onClick={async () => {
              try {
                await removeContentItem({
                  courseId,
                  moduleId,
                  lessonId,
                  contentItemId,
                });
              } catch {
                // Surfaced via the error above; keep the dialog open.
                return;
              }
              const row = triggerRef.current?.closest('[data-content-row]');
              // The add buttons follow the last row, so a sibling only counts
              // if it is a row.
              const neighbour = [
                row?.nextElementSibling,
                row?.previousElementSibling,
              ].find((element) => element?.matches('[data-content-row]'));
              afterRemoval.current =
                neighbour?.querySelector<HTMLElement>(ROW_CONTROLS) ??
                row
                  ?.closest('article')
                  ?.querySelector<HTMLElement>('button, a[href]') ??
                null;
              setOpen(false);
              onRemoved?.();
              void queryClient.invalidateQueries({
                queryKey: course.view.queryKey({ courseId }),
              });
            }}
          >
            {archive ? 'Archive video' : 'Remove video'}
          </PendingButton>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
