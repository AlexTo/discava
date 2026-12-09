/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CourseReviewBanner } from './course-review-banner';

const decision = (extra = {}) => ({
  type: 'changes_requested' as const,
  at: '2026-11-20T10:00:00.000Z',
  byName: 'Grace Hopper',
  message: 'Add a lesson on testing.\nFix the price.',
  ...extra,
});

describe('CourseReviewBanner', () => {
  afterEach(() => vi.restoreAllMocks());

  it('writes the date the portal way whatever the browser locale', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
    vi.spyOn(Date.prototype, 'toLocaleDateString').mockReturnValue(
      '20.11.2026',
    );
    const { rerender } = render(
      <CourseReviewBanner state="draft" latestDecision={decision()} />,
    );
    expect(screen.getByTestId('course-review-banner')).toHaveTextContent(
      /Changes requested by Grace Hopper on 2[01] Nov 2026/,
    );

    rerender(
      <CourseReviewBanner
        state="taken_down"
        latestDecision={decision({ type: 'taken_down' })}
      />,
    );
    expect(screen.getByTestId('course-review-banner')).toHaveTextContent(
      /This course was taken down by Grace Hopper on 2[01] Nov 2026/,
    );
  });

  it('shows who asked for changes, when, and the message', () => {
    render(<CourseReviewBanner state="draft" latestDecision={decision()} />);

    const banner = screen.getByTestId('course-review-banner');
    expect(banner).toHaveTextContent('Changes requested by Grace Hopper on');
    expect(banner).toHaveTextContent(/2026/);
    expect(banner).toHaveTextContent('Add a lesson on testing.');
  });

  it('wraps the title instead of clamping it, so the date stays visible', () => {
    render(<CourseReviewBanner state="draft" latestDecision={decision()} />);

    const title = screen.getByText(/Changes requested by Grace Hopper/);
    expect(title).not.toHaveClass('line-clamp-1');
    expect(title).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('keeps the line breaks of the message', () => {
    render(<CourseReviewBanner state="draft" latestDecision={decision()} />);

    expect(screen.getByText(/Add a lesson on testing/)).toHaveClass(
      'whitespace-pre-line',
    );
  });

  it('scrolls a long message inside the banner, reachable by keyboard', () => {
    render(<CourseReviewBanner state="draft" latestDecision={decision()} />);

    const message = screen.getByLabelText('Feedback');
    expect(message).toHaveAttribute('tabindex', '0');
    expect(message).toHaveClass('max-h-60', 'overflow-y-auto');
  });

  it('renders a message with a script tag as text', () => {
    const message = '<script>alert(1)</script><b>bold</b>';
    const { container } = render(
      <CourseReviewBanner
        state="draft"
        latestDecision={decision({ message })}
      />,
    );

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(container.querySelector('script, b')).toBeNull();
  });

  it('shows until the course is submitted again', () => {
    const { rerender } = render(
      <CourseReviewBanner state="draft" latestDecision={decision()} />,
    );
    expect(screen.getByTestId('course-review-banner')).toBeInTheDocument();

    rerender(
      <CourseReviewBanner state="in_review" latestDecision={decision()} />,
    );
    expect(screen.queryByTestId('course-review-banner')).toBeNull();
  });

  it('shows a takedown only while the course is taken down', () => {
    const takenDown = decision({ type: 'taken_down', message: 'Copyright' });
    const { rerender } = render(
      <CourseReviewBanner state="taken_down" latestDecision={takenDown} />,
    );
    expect(screen.getByTestId('course-review-banner')).toHaveTextContent(
      'This course was taken down by Grace Hopper',
    );

    rerender(
      <CourseReviewBanner state="published" latestDecision={takenDown} />,
    );
    expect(screen.queryByTestId('course-review-banner')).toBeNull();
  });

  it.each([
    ['no decision', undefined],
    ['an approval', decision({ type: 'approved' })],
    ['a restore', decision({ type: 'restored' })],
  ])('shows nothing for %s', (_, latestDecision) => {
    render(
      <CourseReviewBanner state="published" latestDecision={latestDecision} />,
    );

    expect(screen.queryByTestId('course-review-banner')).toBeNull();
  });
});
