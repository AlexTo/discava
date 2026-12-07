/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusMessage, useStatusMessage } from './status-message';

describe('StatusMessage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renders the status region while empty', () => {
    render(<StatusMessage message={null} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows the text, then clears it after clearAfter', () => {
    render(<StatusMessage message="Saved" clearAfter={1000} />);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('sets a repeated message again', () => {
    const { rerender } = render(
      <StatusMessage message="Saved" clearAfter={1000} />,
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(<StatusMessage message={null} clearAfter={1000} />);
    rerender(<StatusMessage message="Saved" clearAfter={1000} />);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Saved');
  });

  it('shows and announces the same message again when announced twice', () => {
    function Harness() {
      const [status, announce] = useStatusMessage();
      return (
        <>
          <button type="button" onClick={() => announce('Deleted')}>
            go
          </button>
          <StatusMessage {...status} clearAfter={1000} />
        </>
      );
    }
    render(<Harness />);
    act(() => {
      screen.getByRole('button').click();
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Deleted');
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => {
      screen.getByRole('button').click();
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Deleted');
  });
});
