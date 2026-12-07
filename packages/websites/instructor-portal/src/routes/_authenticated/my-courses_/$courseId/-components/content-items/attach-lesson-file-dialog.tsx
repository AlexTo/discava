/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { StatusMessage } from '@discava/common-shadcn/components/status-message';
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
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@discava/common-shadcn/components/ui/item';
import { Label } from '@discava/common-shadcn/components/ui/label';
import { Progress } from '@discava/common-shadcn/components/ui/progress';
import { Textarea } from '@discava/common-shadcn/components/ui/textarea';
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { cn } from '@discava/common-shadcn/lib/utils';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { fileKind, formatFileSize } from '@discava/common-web-utils/file-size';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Upload } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { type FileRejection, useDropzone } from 'react-dropzone';
import { useInstructorApi } from '../../../../../../api';
import { putFileWithProgress } from '../../../../../../lib/put-file-with-progress';

// What a file item may be, as instructor-api allows it (common-server-utils'
// LESSON_FILE_TYPES): documents, spreadsheets, slides, plain text, images and
// zip archives (#102).
const ACCEPTED_FILE_TYPES = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    '.docx',
  ],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
    '.xlsx',
  ],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': [
    '.pptx',
  ],
  'application/vnd.oasis.opendocument.text': ['.odt'],
  'application/vnd.oasis.opendocument.spreadsheet': ['.ods'],
  'application/vnd.oasis.opendocument.presentation': ['.odp'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
  'text/markdown': ['.md'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/gif': ['.gif'],
  'image/webp': ['.webp'],
  'application/zip': ['.zip'],
};

const ALLOWED_LIST = Object.values(ACCEPTED_FILE_TYPES).flat().join(', ');

// As common-server-utils' LESSON_FILE_MAX_BYTES, which instructor-api enforces.
const MAX_FILE_BYTES = 100 * 1024 * 1024;

type PendingUpload = {
  contentItemId: string;
  objectKey: string;
  fileName: string;
  fileSize: number;
};

// Why the dropzone turned a file away.
const rejectionMessage = ([rejection]: FileRejection[]) =>
  rejection?.errors.some(({ code }) => code === 'file-too-large')
    ? `That file is larger than ${formatFileSize(MAX_FILE_BYTES)}.`
    : `That type of file can't be attached. Allowed: ${ALLOWED_LIST}.`;

// Adds a file item to a lesson (#102), or edits one: its title, description
// and, optionally, a replacement file. The file uploads as soon as it's
// chosen; Save attaches it.
export function AttachLessonFileDialog({
  courseId,
  moduleId,
  lessonId,
  contentItemId,
  title,
  description,
  fileName,
  fileSize,
  trigger,
}: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  /** Set when editing an existing file item; omitted when adding one. */
  contentItemId?: string;
  title?: string;
  description?: string;
  /** The item's current file, when editing. */
  fileName?: string;
  fileSize?: number;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [titleValue, setTitleValue] = useState(title ?? '');
  // Whether the title has been typed in since the dialog opened. Once it has,
  // an upload finishing never changes it (#256).
  const titleTyped = useRef(false);
  const [descriptionValue, setDescriptionValue] = useState(description ?? '');
  const [pendingUpload, setPendingUpload] = useState<PendingUpload>();
  const [error, setError] = useState<string>();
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
    contentItem.createFileUploadUrl.mutationOptions(),
  );
  const { mutateAsync: createFileItem, isPending: isCreating } = useMutation(
    contentItem.createFile.mutationOptions(),
  );
  const { mutateAsync: updateFileItem, isPending: isUpdating } = useMutation(
    contentItem.updateFile.mutationOptions(),
  );
  const isSaving = isCreating || isUpdating;

  const uploadFile = async (file: File) => {
    setError(undefined);
    setUploadProgress(0);
    setProblems((current) => ({ ...current, file: undefined }));
    try {
      const {
        contentItemId: newContentItemId,
        uploadUrl,
        headers,
        objectKey,
      } = await createUploadUrl({
        courseId,
        moduleId,
        lessonId,
        fileName: file.name,
        fileSize: file.size,
        ...(contentItemId && { contentItemId }),
      });
      await putFileWithProgress(
        uploadUrl,
        headers,
        file,
        setUploadProgress,
        'Failed to upload the file',
      );
      setPendingUpload({
        contentItemId: newContentItemId,
        objectKey,
        fileName: file.name,
        fileSize: file.size,
      });
      // A starting title, the name without its extension, unless there's a
      // title already or one was typed, even if only just: the upload can
      // finish between keystrokes, and the name would land among them.
      if (!titleTyped.current) {
        setTitleValue((current) =>
          current.trim() ? current : file.name.replace(/\.[^.]+$/, ''),
        );
      }
    } catch (failure) {
      setFailedStep('upload');
      setError(apiErrorMessage(failure, 'Failed to upload the file'));
    } finally {
      setUploadProgress(undefined);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: (accepted, rejected) => {
      if (rejected.length > 0) {
        setFailedStep('upload');
        setError(rejectionMessage(rejected));
        return;
      }
      const file = accepted[0];
      if (file) {
        void uploadFile(file);
      }
    },
    multiple: false,
    disabled: isUploading,
    accept: ACCEPTED_FILE_TYPES,
    maxSize: MAX_FILE_BYTES,
  });

  const handleSave = async () => {
    setError(undefined);
    const found = {
      title: titleValue.trim() ? undefined : 'Enter a title.',
      file: isUploading
        ? 'Wait for the upload to finish.'
        : contentItemId || pendingUpload
          ? undefined
          : 'Choose a file.',
    };
    setProblems(found);
    if (found.title || found.file) {
      focusFirstInvalid(contentRef.current);
      return;
    }
    try {
      if (contentItemId) {
        await updateFileItem({
          courseId,
          moduleId,
          lessonId,
          contentItemId,
          title: titleValue.trim(),
          // Sent even when empty: absent means keep the old one.
          description: descriptionValue,
          ...(pendingUpload && {
            objectKey: pendingUpload.objectKey,
            fileName: pendingUpload.fileName,
          }),
        });
      } else if (pendingUpload) {
        await createFileItem({
          courseId,
          moduleId,
          lessonId,
          contentItemId: pendingUpload.contentItemId,
          objectKey: pendingUpload.objectKey,
          fileName: pendingUpload.fileName,
          title: titleValue.trim(),
          description: descriptionValue || undefined,
        });
      }
      await queryClient.invalidateQueries({
        queryKey: course.view.queryKey({ courseId }),
      });
      setOpen(false);
    } catch (failure) {
      setFailedStep('save');
      setError(apiErrorMessage(failure, "Couldn't save the file"));
    }
  };

  const shownFile = pendingUpload ?? (fileName ? { fileName, fileSize } : null);

  // Typed, or an upload finished that Save hasn't attached yet.
  const dirty =
    titleValue !== (title ?? '') ||
    descriptionValue !== (description ?? '') ||
    pendingUpload !== undefined;
  // Starts from what is saved, so each open begins fresh.
  const reset = () => {
    titleTyped.current = false;
    setTitleValue(title ?? '');
    setDescriptionValue(description ?? '');
    setPendingUpload(undefined);
    setError(undefined);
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
          <DialogTitle>{contentItemId ? 'Edit file' : 'Add file'}</DialogTitle>
          <DialogDescription>
            Attach a document for students to download: slides, a worksheet, a
            dataset.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <ErrorAlert
            type="error"
            header={
              failedStep === 'upload'
                ? "Couldn't upload the file"
                : "Couldn't save the file"
            }
          >
            {error}
          </ErrorAlert>
        )}

        <div className="space-y-2">
          <Label htmlFor="lesson-file-title">Title</Label>
          <Input
            id="lesson-file-title"
            value={titleValue}
            onChange={(event) => {
              titleTyped.current = true;
              setTitleValue(event.target.value);
              setProblems((current) => ({ ...current, title: undefined }));
            }}
            placeholder="e.g. Week 1 slides"
            autoFocus
            aria-invalid={Boolean(problems.title)}
            aria-describedby={
              problems.title ? 'lesson-file-title-error' : undefined
            }
          />
          {problems.title && (
            <p
              id="lesson-file-title-error"
              className="text-sm text-destructive"
            >
              {problems.title}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="lesson-file-description">Description</Label>
          <Textarea
            id="lesson-file-description"
            value={descriptionValue}
            onChange={(event) => setDescriptionValue(event.target.value)}
            placeholder="Optional notes for students"
            rows={3}
          />
        </div>

        {shownFile && (
          <Item variant="outline" size="sm">
            <ItemMedia variant="icon">
              <Paperclip />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className="min-w-0 break-words">
                {shownFile.fileName}
              </ItemTitle>
              <ItemDescription>
                {fileKind(shownFile.fileName)}
                {shownFile.fileSize !== undefined &&
                  ` · ${formatFileSize(shownFile.fileSize)}`}
                {pendingUpload && ' · uploaded, Save to attach it'}
              </ItemDescription>
            </ItemContent>
            {contentItemId && !pendingUpload && (
              <ItemActions>
                <DownloadCurrentFile
                  courseId={courseId}
                  moduleId={moduleId}
                  lessonId={lessonId}
                  contentItemId={contentItemId}
                />
              </ItemActions>
            )}
          </Item>
        )}

        <StatusMessage
          message={pendingUpload ? 'File uploaded, Save to attach it' : null}
          visuallyHidden
        />

        <div
          {...getRootProps({
            role: 'button',
            'aria-label': 'Choose a file',
            'aria-describedby': problems.file
              ? 'lesson-file-file-error'
              : undefined,
            'data-invalid': problems.file ? 'true' : undefined,
          })}
          className={cn(
            'cursor-pointer rounded-lg border border-dashed bg-muted/50 px-4 py-4 transition hover:border-primary hover:bg-primary/5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/30',
            isUploading && 'pointer-events-none opacity-60',
          )}
        >
          <input {...getInputProps()} aria-label="File to attach" />
          <div className="flex items-start gap-3">
            <div className="rounded-full bg-secondary p-2 text-secondary-foreground">
              <Upload className="size-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium" role="status">
                {isUploading
                  ? `Uploading… ${uploadProgress}%`
                  : contentItemId || pendingUpload
                    ? 'Drop a file or click to replace it'
                    : 'Drop a file or click to browse'}
              </p>
              <p className="text-xs text-muted-foreground">
                {isDragActive
                  ? 'Release to upload'
                  : `Up to ${formatFileSize(MAX_FILE_BYTES)}. Allowed: ${ALLOWED_LIST}`}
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
            id="lesson-file-file-error"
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

// Downloads the item's current file, through a fresh short-lived link.
function DownloadCurrentFile(key: {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentItemId: string;
}) {
  const { contentItem } = useInstructorApi();
  const queryClient = useQueryClient();
  const [isFetching, setIsFetching] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex items-center gap-2">
      {failed && (
        <span className="text-xs text-destructive">Couldn't download it</span>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isFetching}
        onClick={async () => {
          setFailed(false);
          setIsFetching(true);
          try {
            const { url } = await queryClient.fetchQuery({
              ...contentItem.createFileUrl.queryOptions(key),
              staleTime: 0,
            });
            window.location.href = url;
          } catch {
            setFailed(true);
          } finally {
            setIsFetching(false);
          }
        }}
      >
        {isFetching ? 'Preparing…' : 'Download'}
      </Button>
    </div>
  );
}
