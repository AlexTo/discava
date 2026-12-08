/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  addLesson,
  addModule,
  addTextItem,
  createCourse,
} from '../helpers/instructor-portal.js';
import { PORTALS } from '../helpers/portals.js';
import { screenshot } from '../helpers/screenshots.js';
import { expect, test } from '../helpers/test.js';
import { newUser, signIn, uniqueName } from '../helpers/users.js';

// Emptying an item's Description and saving removes it; it used to come back
// on reload because the dialog sent the cleared field as absent (#1570).
test('an instructor clears a text item’s description', async ({ browser }) => {
  const instructor = await browser.newPage();
  await instructor.goto(`${PORTALS.instructor}/my-courses`);
  await signIn(instructor, newUser('Ivy', ['instructor']));
  await createCourse(instructor, {
    title: uniqueName('E2E item description course'),
    summary: 'A course made by the end-to-end tests.',
  });
  await addModule(instructor, 'Module one');
  await addLesson(instructor, 'Lesson one');
  await addTextItem(instructor, { title: 'Reading A', body: 'Some words.' });

  const edit = async () => {
    await instructor.getByRole('button', { name: 'Edit Reading A' }).click();
    return instructor.getByRole('dialog', { name: 'Edit text' });
  };

  await test.step('the description is set', async () => {
    const dialog = await edit();
    await dialog.getByLabel('Description').fill('old note');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('the description is emptied and saved', async () => {
    const dialog = await edit();
    await expect(dialog.getByLabel('Description')).toHaveValue('old note');
    await dialog.getByLabel('Description').clear();
    await screenshot(instructor, 'description emptied in the edit dialog');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('it stays empty after a reload', async () => {
    await instructor.reload();
    const dialog = await edit();
    await expect(dialog.getByLabel('Description')).toHaveValue('');
    await screenshot(instructor, 'description still empty after a reload');
  });

  await test.step('a body typed then deleted is refused, not saved', async () => {
    // The previous step left its dialog open.
    await instructor
      .getByRole('dialog', { name: 'Edit text' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    const dialog = await edit();
    const body = dialog.getByLabel('Body', { exact: true });
    await body.click();
    await instructor.keyboard.press('ControlOrMeta+a');
    await instructor.keyboard.press('Backspace');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(
      dialog.getByText('Write the text students will read.'),
    ).toBeVisible();
    await expect(body).toBeFocused();
    await screenshot(instructor, 'body deleted in the edit dialog, then saved');
  });
});
