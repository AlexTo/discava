/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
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
import { useDiscardGuard } from '@discava/common-shadcn/hooks/use-discard-guard';
import { cn } from '@discava/common-shadcn/lib/utils';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useMutation } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import Cropper, { type Area } from 'react-easy-crop';
import { cropToJpeg } from '../lib/crop-to-jpeg';

// What the browser can draw onto a canvas to crop; whatever it is, it's
// stored as a JPEG (see cropToJpeg).
const ACCEPTED_IMAGE_TYPES = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};
// The original never leaves the browser, so this only stops a file too big
// to crop comfortably.
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

/**
 * A dialog to pick an image, crop it to `aspect` in the browser and hand the
 * JPEG (cut to `output`) to `onSave`, or to remove the current one. The
 * caller uploads and saves it; the dialog closes once that resolves, and shows
 * the message of an error it throws. Closing with a picked image asks first.
 */
export function ImageCropDialog({
  title,
  description,
  fileLabel,
  errorHeader,
  removeErrorHeader,
  aspect,
  output,
  current,
  onSave,
  onRemove,
  removeLabel,
  trigger,
}: {
  title: string;
  description: string;
  /** The accessible name of the file input. */
  fileLabel: string;
  /** The header of the error for a failed save. */
  errorHeader: string;
  /** The header of the error for a failed remove. */
  removeErrorHeader: string;
  aspect: number;
  output: { width: number; height: number };
  /** Shows the image there is now; undefined when there is none. */
  current?: ReactNode;
  onSave: (image: Blob) => Promise<void>;
  onRemove: () => Promise<void>;
  removeLabel: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // An object URL for the picked file, which never leaves the browser
  // uncropped.
  const [source, setSource] = useState<string>();
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area>();
  // Why a file was turned away, or that Save was pressed with none picked.
  const [dropError, setDropError] = useState<string>();
  const [needsImage, setNeedsImage] = useState(false);

  const action = useMutation({
    mutationFn: ({
      run,
    }: {
      kind: 'saving' | 'removing';
      run: () => Promise<void>;
    }) => run(),
    onSuccess: () => {
      setOpen(false);
      reset();
    },
  });
  const busy = action.isPending ? action.variables.kind : undefined;

  useEffect(
    () => () => {
      if (source) URL.revokeObjectURL(source);
    },
    [source],
  );

  const reset = () => {
    setSource(undefined);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setArea(undefined);
    setDropError(undefined);
    setNeedsImage(false);
    action.reset();
  };

  const { getRootProps, getInputProps, isDragActive, rootRef } = useDropzone({
    accept: ACCEPTED_IMAGE_TYPES,
    maxSize: MAX_SOURCE_BYTES,
    multiple: false,
    disabled: busy !== undefined,
    onDrop: ([file], [rejection]) => {
      if (rejection) {
        setDropError(
          rejection.errors[0]?.code === 'file-too-large'
            ? 'Choose an image under 20 MB.'
            : 'Choose a JPEG, PNG or WebP image.',
        );
        return;
      }
      if (file) {
        reset();
        setSource(URL.createObjectURL(file));
      }
    },
  });

  const save = () => {
    if (busy) return;
    if (!source) {
      setNeedsImage(true);
      rootRef.current?.focus();
      return;
    }
    if (!area) return;
    action.mutate({
      kind: 'saving',
      run: async () => onSave(await cropToJpeg(source, area, output)),
    });
  };

  const remove = () => {
    if (busy) return;
    action.mutate({ kind: 'removing', run: onRemove });
  };

  // Closing with a picked image asks first; while a request runs it can't close.
  const { contentProps, requestClose, confirmation } = useDiscardGuard({
    dirty: source !== undefined && busy === undefined,
    discard: () => {
      if (busy) return;
      setOpen(false);
      reset();
    },
  });

  const failure = action.isError
    ? {
        header:
          action.variables.kind === 'removing'
            ? removeErrorHeader
            : errorHeader,
        message: apiErrorMessage(action.error),
      }
    : dropError
      ? { header: errorHeader, message: dropError }
      : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else requestClose();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-xl" {...contentProps}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {source ? (
          <div className="space-y-3">
            <div
              className="relative mx-auto max-h-[50vh] w-full overflow-hidden rounded-lg bg-muted"
              style={{ aspectRatio: aspect }}
            >
              <Cropper
                image={source}
                crop={crop}
                zoom={zoom}
                aspect={aspect}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_, pixels) => setArea(pixels)}
              />
            </div>
            <label className="flex items-center gap-3 text-sm text-muted-foreground">
              Zoom
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(event) => {
                  if (!busy) setZoom(Number(event.target.value));
                }}
                aria-disabled={busy !== undefined || undefined}
                className="w-full accent-primary"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-3">
            {current}
            <div
              {...getRootProps({
                'aria-describedby': needsImage ? 'image-needed' : undefined,
              })}
              className={cn(
                'flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground transition-colors hover:bg-accent/40',
                isDragActive && 'border-primary bg-accent/40',
              )}
            >
              <input {...getInputProps()} aria-label={fileLabel} />
              <Upload className="size-5" aria-hidden="true" />
              <span>
                Drop an image here, or click to browse
                <br />
                JPEG, PNG or WebP, up to 20 MB
              </span>
            </div>
            {needsImage && (
              <p id="image-needed" className="text-sm text-destructive">
                Choose an image first.
              </p>
            )}
          </div>
        )}

        {failure && (
          <ErrorAlert type="error" header={failure.header}>
            {failure.message}
          </ErrorAlert>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <div>
            {source ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (!busy) reset();
                }}
                aria-disabled={busy !== undefined || undefined}
              >
                Choose another image
              </Button>
            ) : (
              current && (
                <PendingButton
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={remove}
                  pending={busy === 'removing'}
                  pendingLabel="Removing…"
                >
                  {removeLabel}
                </PendingButton>
              )
            )}
          </div>
          <PendingButton
            type="button"
            onClick={save}
            pending={busy === 'saving'}
            pendingLabel="Saving…"
            aria-disabled={busy === 'removing' || undefined}
          >
            Save
          </PendingButton>
        </DialogFooter>
        {confirmation}
      </DialogContent>
    </Dialog>
  );
}
