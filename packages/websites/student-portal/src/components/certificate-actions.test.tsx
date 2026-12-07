/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CertificateActions } from './certificate-actions';

vi.mock('../api', () => ({ useCoreApiClient: () => ({}) }));
vi.mock('./add-to-linkedin-button', () => ({
  AddToLinkedInButton: () => null,
}));

describe('CertificateActions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });
  afterEach(() => vi.useRealTimers());

  const copyLink = async () => {
    await act(async () => {
      screen.getByRole('button', { name: 'Copy link' }).click();
    });
    act(() => {
      vi.advanceTimersByTime(10);
    });
  };

  it('shows and announces "Link copied" every time the link is copied', async () => {
    render(
      <CertificateActions
        courseId="course-1"
        certificateId="cert-1"
        courseTitle="Linear Algebra"
        completedAt="2026-01-01T00:00:00.000Z"
      />,
    );

    await copyLink();
    expect(screen.getByRole('status')).toHaveTextContent('Link copied');

    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await copyLink();
    expect(screen.getByRole('status')).toHaveTextContent('Link copied');
  });
});
