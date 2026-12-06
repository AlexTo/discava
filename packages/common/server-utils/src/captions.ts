/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// Caption files (WebVTT) for lesson videos: where they live and what an
// uploaded one must look like.

/** The largest caption file accepted: 1 MB. */
export const CAPTION_MAX_BYTES = 1_048_576;

/** The latest a cue may start or end: 24 hours, beyond any lesson video. */
export const CAPTION_MAX_SECONDS = 24 * 60 * 60;

interface ItemRef {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentItemId: string;
}

const itemFolder = (ref: ItemRef) =>
  `courses/${ref.courseId}/modules/${ref.moduleId}/lessons/${ref.lessonId}/content-items/${ref.contentItemId}`;

/**
 * A track's key in the lesson media bucket, inside its version's folder, so
 * the signed cookies that authorise the version cover it and retiring the
 * version deletes it.
 */
export const captionKey = (ref: ItemRef, nonce: string, trackId: string) =>
  `${itemFolder(ref)}/${nonce}/captions/${trackId}.vtt`;

/** Where an instructor's caption upload lands, in the upload bucket. */
export const captionUploadKey = (ref: ItemRef, uploadId: string) =>
  `${itemFolder(ref)}/captions/${uploadId}.vtt`;

/**
 * The Transcribe job for a video version's automatic captions. Unique per
 * version, so a replacement never collides with the old version's job.
 */
export const transcribeJobName = (contentItemId: string, nonce: string) =>
  `captions-${contentItemId}-${nonce}`;

/**
 * The audio-only file the transcode writes for Transcribe, in the upload
 * bucket (private, expiring), where Transcribe reads it.
 */
export const transcribeInputKey = (nonce: string) =>
  `transcribe-input/${nonce}.mp4`;

/**
 * Where Transcribe writes its outputs for a version, in the lesson media
 * bucket, ending in `/`. Outside `<nonce>/*` on purpose: the signed cookies
 * authorise that folder, and students must not be able to fetch the JSON
 * transcript. transcribe-complete copies the WebVTT into the version's
 * captions folder and deletes what is left here.
 */
export const transcribeOutputPrefix = (ref: ItemRef, nonce: string) =>
  `${itemFolder(ref)}/transcribe-output/${nonce}/`;

// A course's preview video lives in one folder per attempt, beside the
// lessons': courses/<courseId>/preview/<nonce>/.
export const previewFolder = (courseId: string) =>
  `courses/${courseId}/preview`;

/** A preview track's key, inside its version's folder (as captionKey). */
export const previewCaptionKey = (
  courseId: string,
  nonce: string,
  trackId: string,
) => `${previewFolder(courseId)}/${nonce}/captions/${trackId}.vtt`;

/** The Transcribe job for a preview version's automatic captions. */
export const previewTranscribeJobName = (courseId: string, nonce: string) =>
  `captions-preview-${courseId}-${nonce}`;

/** As transcribeOutputPrefix, for a preview: outside `<nonce>/*`. */
export const previewTranscribeOutputPrefix = (
  courseId: string,
  nonce: string,
) => `${previewFolder(courseId)}/transcribe-output/${nonce}/`;

/**
 * Whether bytes are a WebVTT file we accept: an optional UTF-8 byte order
 * mark, then `WEBVTT` followed by a space, tab or newline; valid UTF-8 with no
 * NUL bytes; at least one cue timing line (`-->`).
 */
export const isWebVtt = (bytes: Uint8Array): boolean => {
  if (bytes.includes(0)) {
    return false;
  }
  let text: string;
  try {
    // ignoreBOM keeps a leading BOM in the text so it can be skipped below.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return false;
  }
  const body = text.startsWith('﻿') ? text.slice(1) : text;
  return /^WEBVTT[ \t\r\n]|^WEBVTT$/.test(body) && /^.*-->.*$/m.test(body);
};

const CUE_TIMING =
  /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\.(\d{3})\s+-->\s+(?:(\d+):)?(\d{1,2}):(\d{2})\.(\d{3})(?:\s|$)/;

const toSeconds = (h: string | undefined, m: string, s: string, ms: string) =>
  Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;

/**
 * The first cue timing line of a WebVTT file that cannot be indexed or played
 * (a time that is not finite or is past CAPTION_MAX_SECONDS, or a cue that
 * ends before it starts), as the line's text; undefined when every timing
 * line is sane. Call it on text isWebVtt accepted.
 */
export const findInvalidCueTiming = (bytes: Uint8Array): string | undefined => {
  const text = new TextDecoder().decode(bytes);
  for (const line of text.split(/\r\n?|\n/)) {
    const match = CUE_TIMING.exec(line);
    if (!match) {
      continue;
    }
    const start = toSeconds(match[1], match[2], match[3], match[4]);
    const end = toSeconds(match[5], match[6], match[7], match[8]);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > CAPTION_MAX_SECONDS ||
      end > CAPTION_MAX_SECONDS ||
      end < start
    ) {
      return line.trim().slice(0, 80);
    }
  }
  return undefined;
};
