/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { IMyEnrolment } from '@discava/core-api';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { UpNext } from './course-progress-card';

describe('UpNext', () => {
  it('wraps long unbroken module and lesson titles anywhere', () => {
    const long = (word: string) => word.repeat(70);
    render(
      <UpNext
        course={
          {
            courseId: 'course-1',
            title: 'Linear Algebra',
            status: 'active',
            nextLesson: {
              lessonId: 'lesson-1',
              title: long('l'),
              moduleTitle: long('m'),
              moduleIndex: 0,
            },
          } as IMyEnrolment
        }
      />,
    );

    // The signed-in home's hero card does not clip, so an unwrapped line
    // made the page scroll sideways at 375px; in My Learning it was cut off.
    expect(screen.getByText(long('l')).closest('p')).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
  });
});
