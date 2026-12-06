/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Button } from '@discava/common-shadcn/components/ui/button';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithInstructorApi } from '../../../../../../test/render-with-instructor-api';
import { AttachLessonFileDialog } from './attach-lesson-file-dialog';

const lesson = { courseId: 'course-1', moduleId: 'module-1', lessonId: 'l1' };

// The PUT straight to S3 goes through XMLHttpRequest, for its progress. Each
// upload waits until the test finishes it.
let uploads: FakeUpload[] = [];
class FakeUpload {
  upload: { onprogress?: (event: ProgressEvent) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  status = 0;
  open() {}
  setRequestHeader() {}
  send() {
    uploads.push(this);
  }
  finish() {
    this.status = 200;
    this.onload?.();
  }
}

beforeEach(() => {
  uploads = [];
  vi.stubGlobal('XMLHttpRequest', FakeUpload);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const openDialog = () => {
  const rendered = renderWithInstructorApi(
    <AttachLessonFileDialog
      {...lesson}
      trigger={<Button type="button">File</Button>}
    />,
    {
      handlers: {
        'contentItem.createFileUploadUrl': () => ({
          contentItemId: 'item-1',
          uploadUrl: 'https://upload.example.com/put',
          headers: {},
          objectKey: 'uploads/item-1/worksheet.pdf',
        }),
        'contentItem.createFile': () => ({}),
      },
    },
  );
  return rendered;
};

const pickFile = async (
  user: ReturnType<typeof renderWithInstructorApi>['user'],
) => {
  await user.click(screen.getByRole('button', { name: 'File' }));
  await user.upload(
    screen.getByLabelText('File to attach'),
    new File(['%PDF'], 'worksheet.pdf', { type: 'application/pdf' }),
  );
  await waitFor(() => expect(uploads).toHaveLength(1));
};

const title = () => screen.getByLabelText('Title');

describe('AttachLessonFileDialog', () => {
  it('describes the dialog with its intro', async () => {
    const { user } = openDialog();
    await user.click(screen.getByRole('button', { name: 'File' }));

    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/\S/);
  });

  it('keeps Save enabled, and on Save with nothing chosen focuses the title and says what is missing', async () => {
    const { calls, user } = openDialog();
    await user.click(screen.getByRole('button', { name: 'File' }));

    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(title()).toHaveFocus());
    expect(title()).toBeInvalid();
    expect(title()).toHaveAccessibleDescription('Enter a title.');
    expect(
      screen.getByRole('button', { name: 'Choose a file' }),
    ).toHaveAccessibleDescription('Choose a file.');
    expect(calls).toEqual([]);
  });

  it('says to wait while a file is still uploading', async () => {
    const { user } = openDialog();
    await pickFile(user);
    await user.type(title(), 'Worksheet one');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByText('Wait for the upload to finish.'),
    ).toBeVisible();
    uploads[0].finish();
  });

  it('starts the title from the file’s name, once uploaded', async () => {
    const { user } = openDialog();

    await pickFile(user);
    uploads[0].finish();

    await waitFor(() => expect(title()).toHaveValue('worksheet'));
  });

  it('keeps a title typed while the file uploads', async () => {
    const { user, calls } = openDialog();

    await pickFile(user);
    await user.type(title(), 'Worksheet one');
    uploads[0].finish();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(),
    );
    expect(title()).toHaveValue('Worksheet one');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: 'contentItem.createFile',
        input: expect.objectContaining({ title: 'Worksheet one' }),
      }),
    );
  });

  // Invariant: once the instructor types in the title, the upload finishing
  // never changes it (#256), even in the moment typing over a title empties
  // the field.
  it('leaves a title being typed alone, even while it is empty', async () => {
    const { user } = openDialog();

    await pickFile(user);
    await user.type(title(), 'W');
    await user.clear(title());
    uploads[0].finish();

    await waitFor(() =>
      expect(screen.queryByLabelText('Upload progress')).toBeNull(),
    );
    expect(title()).toHaveValue('');
  });

  it('lets a long file name wrap', async () => {
    const { user } = openDialog();

    await pickFile(user);
    uploads[0].finish();

    expect(await screen.findByText('worksheet.pdf')).toHaveClass(
      'min-w-0',
      'break-words',
    );
  });

  it('asks before closing once a file has uploaded but is not saved', async () => {
    const { user } = openDialog();

    await pickFile(user);
    uploads[0].finish();
    await waitFor(() => expect(title()).toHaveValue('worksheet'));
    await user.keyboard('{Escape}');

    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends an emptied description as an empty string when editing, so it is cleared', async () => {
    const { calls, user } = renderWithInstructorApi(
      <AttachLessonFileDialog
        {...lesson}
        contentItemId="item-1"
        title="Worksheet"
        description="Print this"
        fileName="worksheet.pdf"
        fileSize={4}
        trigger={<Button type="button">File</Button>}
      />,
      { handlers: { 'contentItem.updateFile': () => ({}) } },
    );

    await user.click(screen.getByRole('button', { name: 'File' }));
    await user.clear(screen.getByLabelText('Description'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      path: 'contentItem.updateFile',
      input: {
        ...lesson,
        contentItemId: 'item-1',
        title: 'Worksheet',
        description: '',
      },
    });
  });

  it('closes at once on Escape when nothing was typed or uploaded', async () => {
    const { user } = openDialog();

    await user.click(screen.getByRole('button', { name: 'File' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
