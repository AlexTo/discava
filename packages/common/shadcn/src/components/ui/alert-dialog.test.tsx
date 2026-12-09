/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from './alert-dialog';

const renderOpen = () =>
  render(
    <AlertDialog open>
      <AlertDialogContent>
        <AlertDialogTitle>{`Delete ${'W'.repeat(70)}`}</AlertDialogTitle>
        <AlertDialogDescription>{`Remove ${'W'.repeat(70)}?`}</AlertDialogDescription>
      </AlertDialogContent>
    </AlertDialog>,
  );

describe('AlertDialogContent', () => {
  it('has a single minmax(0,1fr) column so content cannot widen it', () => {
    renderOpen();
    expect(screen.getByRole('alertdialog')).toHaveClass(
      'grid-cols-[minmax(0,1fr)]',
    );
  });

  it('scrolls instead of outgrowing the screen', () => {
    renderOpen();
    expect(screen.getByRole('alertdialog')).toHaveClass(
      'max-h-[calc(100%-2rem)]',
      'overflow-y-auto',
    );
  });

  it('wraps a long unbroken word in the title and description', () => {
    renderOpen();
    expect(screen.getByText(/^Delete W+$/)).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
    expect(screen.getByText(/^Remove W+\?$/)).toHaveClass(
      '[overflow-wrap:anywhere]',
    );
  });
});
