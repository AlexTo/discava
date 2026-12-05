/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ErrorAlert } from './error-alert';

describe('ErrorAlert', () => {
  it('announces an error as an alert', () => {
    render(
      <ErrorAlert type="error" header="Could not save">
        Try again
      </ErrorAlert>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.getByRole('alert')).toHaveTextContent('Try again');
  });

  it('is a status message by default', () => {
    render(<ErrorAlert header="Heads up">Details</ErrorAlert>);
    expect(screen.getByRole('status')).toHaveTextContent('Heads up');
  });

  it('has no retry button without onRetry', () => {
    render(<ErrorAlert header="Heads up">Details</ErrorAlert>);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers a retry button that calls onRetry once', () => {
    const onRetry = vi.fn();
    render(
      <ErrorAlert header="Heads up" onRetry={onRetry}>
        Details
      </ErrorAlert>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  // Left to auto-placement, the button falls in Alert's zero-width icon
  // column and its label spills out of the alert (#775).
  it('puts the retry button in the content column, at its own width', () => {
    render(
      <ErrorAlert header="Heads up" onRetry={() => undefined}>
        Details
      </ErrorAlert>,
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveClass(
      'col-start-2',
      'justify-self-start',
    );
  });

  it('labels the retry button as asked', () => {
    render(
      <ErrorAlert
        header="Heads up"
        onRetry={() => undefined}
        retryLabel="Reload"
      >
        Details
      </ErrorAlert>,
    );
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  // Screens mount the alert only while their query is in error, so retrying
  // removes the focused button and focus would fall to <body>.
  it('moves focus to the page heading when Try again removes the alert', async () => {
    const Screen = () => {
      const [failed, setFailed] = React.useState(true);
      return (
        <div>
          <h1>Courses</h1>
          {failed && (
            <ErrorAlert
              type="error"
              header="Couldn't load"
              onRetry={() => setFailed(false)}
            >
              Details
            </ErrorAlert>
          )}
        </div>
      );
    };
    render(<Screen />);
    const button = screen.getByRole('button', { name: 'Try again' });
    button.focus();
    fireEvent.click(button);

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Courses' })).toHaveFocus(),
    );
  });

  it('leaves focus alone when something else took it', async () => {
    const Screen = () => {
      const [failed, setFailed] = React.useState(true);
      return (
        <div>
          <h1>Courses</h1>
          {failed && (
            <ErrorAlert header="Couldn't load" onRetry={() => setFailed(false)}>
              Details
            </ErrorAlert>
          )}
          {!failed && <input aria-label="Search" />}
        </div>
      );
    };
    render(<Screen />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    screen.getByLabelText('Search').focus();

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(screen.getByLabelText('Search')).toHaveFocus();
  });
});
