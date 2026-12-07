/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * `text` up to the longest whole-character (grapheme cluster) prefix of at most
 * `max` UTF-16 units, so an emoji is never split into a lone surrogate.
 */
export const textPrefix = (text: string, max: number): string => {
  if (text.length <= max) {
    return text;
  }
  let kept = '';
  for (const { segment } of graphemes.segment(text)) {
    if (kept.length + segment.length > max) {
      break;
    }
    kept += segment;
  }
  return kept;
};
