/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  type FontInput,
  measureText,
  PDF,
  rgb,
  StandardFonts,
} from '@libpdf/core';

export interface ICertificatePdfInput {
  learnerName: string;
  courseTitle: string;
  completedAt: string;
  /** In display form, e.g. 0123-4567-89AB-CDEF. */
  certificateId: string;
  verifyUrl: string;
  /** What the certificate confirms, one entry per line. */
  statement: string[];
}

// Landscape A4, in points.
const WIDTH = 841.89;
const HEIGHT = 595.28;
const MARGIN = 60;

// The standard fonts draw WinAnsi only: printable ASCII, Latin-1 and the
// punctuation WinAnsi keeps in 0x80 to 0x9F (dashes, curly quotes, the
// ellipsis, the euro sign, ...). Everything else (CJK, emoji, other scripts)
// becomes one `?` per character.
const WIN_ANSI_EXTRAS = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

const sanitise = (text: string): string =>
  Array.from(text, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return (code >= 0x20 && code <= 0x7e) ||
      (code >= 0xa0 && code <= 0xff) ||
      WIN_ANSI_EXTRAS.has(char)
      ? char
      : '?';
  }).join('');

/**
 * The date a certificate shows, in UTC so it reads the same wherever and
 * whenever it is viewed, e.g. `19 November 2026`. The PDF prints it and the
 * certificate page shows the string the API returns.
 */
export const formatDate = (completedAt: string): string => {
  const date = new Date(completedAt);
  return Number.isNaN(date.getTime())
    ? sanitise(completedAt)
    : date.toLocaleDateString('en-AU', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
};

// Breaks `text` at spaces into lines no wider than `width`.
const wrap = (
  text: string,
  font: FontInput,
  size: number,
  width: number,
): string[] => {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const next = current ? `${current} ${word}` : word;
    if (current && measureText(next, font, size) > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  lines.push(current);
  return lines;
};

// The course title wraps to at most this many lines, at the largest size from
// TITLE_SIZE down to TITLE_MIN_SIZE that also leaves the statement a line gap
// of at least STATEMENT_MIN_STEP. The date, ID and verification URL sit under
// the statement, no higher than DATE_Y and no lower than STATEMENT_FLOOR allows.
const TITLE_SIZE = 26;
const TITLE_MIN_SIZE = 14;
const TITLE_MAX_LINES = 3;
const TITLE_TOP = 270;
const STATEMENT_SIZE = 10;
const STATEMENT_STEP = 14;
const STATEMENT_MIN_STEP = 12;
// The lowest the statement's last line goes: the date is then at 100 and the
// verification URL at 50, inside the border.
const STATEMENT_FLOOR = 123;
const DATE_Y = 145;

const titleBaselines = (size: number, count: number): number[] =>
  Array.from(
    { length: count },
    (_, index) => TITLE_TOP - 0.75 * size - index * 1.15 * size,
  );

// The statement starts a little below the title's last line; one line of a
// 26-point title puts it where it always was, at 224.
const statementTop = (size: number, lastBaseline: number): number =>
  lastBaseline - (0.25 * size + 19.5);

const statementStep = (top: number, lineCount: number): number =>
  Math.min(
    STATEMENT_STEP,
    (top - STATEMENT_FLOOR) / Math.max(1, lineCount - 1),
  );

/**
 * A certificate as one landscape A4 page: heading, learner, course, statement
 * of what was assessed, date, ID and verification URL. The course title wraps
 * onto up to three lines, getting smaller only as far as it must; other text
 * that wouldn't fit between the margins shrinks (to a floor, below which it is
 * cut with an ellipsis) so the page stays one.
 */
export const drawCertificatePdf = async (
  input: ICertificatePdfInput,
): Promise<Uint8Array> => {
  const pdf = PDF.create();
  const page = pdf.addPage({ width: WIDTH, height: HEIGHT });
  const regular = StandardFonts.Helvetica;
  const bold = StandardFonts.HelveticaBold;
  const maxWidth = WIDTH - MARGIN * 2;

  const centred = (
    rawText: string,
    y: number,
    font: FontInput,
    size: number,
    minSize = 8,
  ) => {
    let text = sanitise(rawText);
    let fitted = size;
    while (fitted > minSize && measureText(text, font, fitted) > maxWidth) {
      fitted -= 1;
    }
    while (text.length > 1 && measureText(text, font, fitted) > maxWidth) {
      text = `${text.slice(0, -4)}...`;
    }
    page.drawText(text, {
      x: (WIDTH - measureText(text, font, fitted)) / 2,
      y,
      size: fitted,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
  };

  page.drawRectangle({
    x: 20,
    y: 20,
    width: WIDTH - 40,
    height: HEIGHT - 40,
    borderColor: rgb(0.2, 0.3, 0.5),
    borderWidth: 3,
  });

  centred('Certificate of Completion', 440, bold, 38);
  centred('This certifies that', 390, regular, 16);
  centred(input.learnerName, 340, bold, 32);
  centred('has completed the course', 295, regular, 16);

  // Under the course title, wrapped to the margins, shrinking the line gap
  // when there are many so the page stays one.
  const lines = input.statement.flatMap((line) =>
    wrap(sanitise(line), regular, STATEMENT_SIZE, maxWidth),
  );
  // The gap the statement gets under a one-line title, or the minimum,
  // whichever is smaller: a long title may not squeeze it below that.
  const neededStep = Math.min(
    STATEMENT_MIN_STEP,
    statementStep(
      statementTop(TITLE_SIZE, titleBaselines(TITLE_SIZE, 1)[0] ?? TITLE_TOP),
      lines.length,
    ),
  );
  const layTitle = (size: number) => {
    const titleLines = wrap(sanitise(input.courseTitle), bold, size, maxWidth);
    const baselines = titleBaselines(size, titleLines.length);
    return {
      size,
      titleLines,
      baselines,
      top: statementTop(size, baselines.at(-1) ?? TITLE_TOP),
    };
  };
  const fits = (title: ReturnType<typeof layTitle>) =>
    title.titleLines.length <= TITLE_MAX_LINES &&
    statementStep(title.top, lines.length) >= neededStep - 0.01;
  let title = layTitle(TITLE_SIZE);
  for (
    let size = TITLE_SIZE - 1;
    !fits(title) && size >= TITLE_MIN_SIZE;
    size--
  ) {
    title = layTitle(size);
  }
  if (title.titleLines.length > TITLE_MAX_LINES) {
    // Still too long at the smallest size: keep three lines and end the last
    // with an ellipsis.
    const kept = title.titleLines.slice(0, TITLE_MAX_LINES);
    kept[TITLE_MAX_LINES - 1] = `${kept[TITLE_MAX_LINES - 1]}...`;
    const baselines = titleBaselines(title.size, TITLE_MAX_LINES);
    title = {
      size: title.size,
      titleLines: kept,
      baselines,
      top: statementTop(title.size, baselines.at(-1) ?? TITLE_TOP),
    };
  }
  // A single word wider than the margins still shrinks or is cut in `centred`.
  title.titleLines.forEach((line, index) => {
    centred(line, title.baselines[index] ?? TITLE_TOP, bold, title.size);
  });
  const step = statementStep(title.top, lines.length);
  lines.forEach((line, index) => {
    centred(line, title.top - index * step, regular, STATEMENT_SIZE);
  });

  const dateY = Math.min(DATE_Y, title.top - (lines.length - 1) * step - 23);
  centred(`Completed on ${formatDate(input.completedAt)}`, dateY, regular, 16);
  centred(`Certificate ID: ${input.certificateId}`, dateY - 25, regular, 13);
  centred(`Verify at ${input.verifyUrl}`, dateY - 50, regular, 11);

  return pdf.save();
};
