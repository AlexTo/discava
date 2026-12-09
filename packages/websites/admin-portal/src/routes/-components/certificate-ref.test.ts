/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { parseCertificateRef } from './certificate-ref';

describe('parseCertificateRef', () => {
  it('reduces a public certificate link to its ID', () => {
    expect(
      parseCertificateRef(
        'https://discava.app/certificates/NY3J-0DBB-9QW6-FTQS',
      ),
    ).toBe('NY3J-0DBB-9QW6-FTQS');
    expect(
      parseCertificateRef(
        ' https://discava.app/certificates/NY3J-0DBB-9QW6-FTQS/?utm=a#top ',
      ),
    ).toBe('NY3J-0DBB-9QW6-FTQS');
  });

  it('returns a bare ID as typed, trimmed', () => {
    expect(parseCertificateRef('  ny3j0dbb9qw6ftqs ')).toBe('ny3j0dbb9qw6ftqs');
    expect(parseCertificateRef('NY3J-0DBB-9QW6-FTQS')).toBe(
      'NY3J-0DBB-9QW6-FTQS',
    );
    expect(parseCertificateRef('')).toBe('');
  });

  it('leaves a link with no certificate in it for the lookup to reject', () => {
    expect(parseCertificateRef('https://discava.app/learn/abc')).toBe(
      'https://discava.app/learn/abc',
    );
  });
});
