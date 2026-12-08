/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithInstructorApi } from '../../../../../../../../test/render-with-instructor-api';
import { FilePreview } from './file-preview';

let pdfFails = false;
let pdfThrows = false;
vi.mock('./pdf-preview', () => ({
  PdfPreview: ({ url, onError }: { url: string; onError: () => void }) => {
    if (pdfThrows) {
      throw new Error('InvalidPDFException');
    }
    if (pdfFails) {
      queueMicrotask(onError);
    }
    return <div data-testid="pdf">{url}</div>;
  },
}));

const ref = { courseId: 'c1', contentItemId: 'i1', userId: 'u1', version: 1 };
const file = (over = {}) => ({
  fileName: 'essay.pdf',
  fileSize: 2048,
  mimeType: 'application/pdf',
  previewable: 'pdf' as 'pdf' | 'image' | null,
  ...over,
});
const handlers = {
  'assignmentSubmission.fileUrl': () => ({ url: 'https://files.test/a' }),
};

describe('FilePreview', () => {
  it('shows an image in an img', async () => {
    renderWithInstructorApi(
      <FilePreview
        {...ref}
        file={file({ fileName: 'a.png', previewable: 'image' })}
      />,
      { handlers },
    );

    const img = await screen.findByRole('img', { name: /a\.png/ });
    expect(img).toHaveAttribute('src', 'https://files.test/a');
  });

  it('loads a PDF through the lazy preview', async () => {
    pdfFails = false;
    renderWithInstructorApi(<FilePreview {...ref} file={file()} />, {
      handlers,
    });

    expect(await screen.findByTestId('pdf')).toHaveTextContent(
      'https://files.test/a',
    );
  });

  it('falls back to the message when the PDF preview throws while loading', async () => {
    pdfThrows = true;
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    renderWithInstructorApi(<FilePreview {...ref} file={file()} />, {
      handlers,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "This file can't be previewed",
    );
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
    pdfThrows = false;
    consoleError.mockRestore();
  });

  it('offers only the details and Download for any other type', async () => {
    const { calls } = renderWithInstructorApi(
      <FilePreview
        {...ref}
        file={file({
          fileName: 'a.docx',
          mimeType: 'application/msword',
          previewable: null,
        })}
      />,
      { handlers },
    );

    expect(screen.getByText('a.docx')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
    expect(screen.queryByTestId('pdf')).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('falls back to Download when the PDF fails to load', async () => {
    pdfFails = true;
    renderWithInstructorApi(<FilePreview {...ref} file={file()} />, {
      handlers,
    });

    expect(
      await screen.findByText("This file can't be previewed"),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download' })).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByTestId('pdf')).not.toBeInTheDocument(),
    );
  });

  it('fetches a new URL when the version changes under the same file name', async () => {
    let n = 0;
    const Resubmitted = () => {
      const [version, setVersion] = useState(1);
      return (
        <>
          <button type="button" onClick={() => setVersion(2)}>
            Resubmit
          </button>
          <FilePreview
            {...ref}
            version={version}
            file={file({ fileName: 'a.png', previewable: 'image' })}
          />
        </>
      );
    };
    const { user } = renderWithInstructorApi(<Resubmitted />, {
      handlers: {
        'assignmentSubmission.fileUrl': () => ({
          url: `https://files.test/v${++n}`,
        }),
      },
    });
    expect(await screen.findByRole('img')).toHaveAttribute(
      'src',
      'https://files.test/v1',
    );

    await user.click(screen.getByRole('button', { name: 'Resubmit' }));

    await waitFor(() =>
      expect(screen.getByRole('img')).toHaveAttribute(
        'src',
        'https://files.test/v2',
      ),
    );
  });

  it('fetches a fresh URL on Download', async () => {
    pdfFails = false;
    const { calls, user } = renderWithInstructorApi(
      <FilePreview {...ref} file={file({ previewable: null })} />,
      { handlers },
    );

    await user.click(screen.getByRole('button', { name: 'Download' }));

    await waitFor(() =>
      expect(
        calls.filter((c) => c.path === 'assignmentSubmission.fileUrl'),
      ).toHaveLength(1),
    );
  });
});
