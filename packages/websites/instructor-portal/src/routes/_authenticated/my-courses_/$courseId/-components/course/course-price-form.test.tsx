/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CoursePriceForm } from './course-price-form';

const COURSE_ID = 'course-1';

const renderForm = (
  priceAmount: number,
  priceCurrency = 'USD',
  handlers = {},
) =>
  renderWithInstructorApi(
    <CoursePriceForm
      courseId={COURSE_ID}
      priceAmount={priceAmount}
      priceCurrency={priceCurrency}
    />,
    { handlers },
  );

const priceField = () => screen.getByLabelText('Price');
const currencyField = () => screen.getByLabelText('Currency');
const save = () => screen.getByRole('button', { name: 'Save price' });

const typePrice = async (
  user: ReturnType<typeof renderForm>['user'],
  value: string,
) => {
  await user.clear(priceField());
  await user.type(priceField(), value);
};

describe('CoursePriceForm', () => {
  it('shows the current price and currency', () => {
    renderForm(1999, 'GBP');

    expect(priceField()).toHaveValue('19.99');
    expect(currencyField()).toHaveValue('GBP');
  });

  it('shows a free course as 0', () => {
    renderForm(0);

    expect(priceField()).toHaveValue('0');
  });

  it('says enrolled students keep their access', () => {
    renderForm(0);

    expect(
      screen.getByText(
        'Students who are already enrolled keep their access; the new price applies to new purchases.',
      ),
    ).toBeInTheDocument();
  });

  it('sends "19.99" as 1999 with the chosen currency', async () => {
    const { calls, user } = renderForm(0, 'USD', {
      'course.setPrice': () => ({}),
    });
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await typePrice(user, '19.99');
    await user.selectOptions(currencyField(), 'EUR');
    await user.click(save());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: 'course.setPrice',
          input: {
            courseId: COURSE_ID,
            priceAmount: 1999,
            priceCurrency: 'EUR',
          },
        },
      ]),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
  });

  it('keeps focus in Price when Enter saves', async () => {
    const { calls, user } = renderForm(0, 'USD', {
      'course.setPrice': () => ({}),
    });

    await typePrice(user, '5');
    await user.keyboard('{Enter}');

    expect(priceField()).toHaveFocus();
    expect(priceField()).not.toBeDisabled();
    expect(currencyField()).not.toBeDisabled();
    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
    expect(priceField()).toHaveFocus();
    expect(calls).toHaveLength(1);
  });

  it('sends 0 as free', async () => {
    const { calls, user } = renderForm(1999, 'USD', {
      'course.setPrice': () => ({}),
    });

    await typePrice(user, '0');
    await user.click(save());

    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: 'course.setPrice',
          input: { courseId: COURSE_ID, priceAmount: 0, priceCurrency: 'USD' },
        },
      ]),
    );
  });

  it.each(['abc', '0.5', '1.234', '-5'])(
    'shows the rule for "%s" and sends nothing',
    async (value) => {
      const { calls, user } = renderForm(0);

      await typePrice(user, value);
      await user.click(save());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'minimum 1.00, maximum 10,000.00',
      );
      expect(calls).toEqual([]);
    },
  );

  it('shows the rule for a price above the maximum and sends nothing', async () => {
    const { calls, user } = renderForm(0);

    await typePrice(user, '10001');
    await user.click(save());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'between 1.00 and 10,000.00',
    );
    expect(calls).toEqual([]);
  });

  it('shows the API message and keeps what was typed when saving fails', async () => {
    const { user } = renderForm(1999, 'GBP', {
      'course.setPrice': () => {
        throw new ApiError(
          'PRECONDITION_FAILED',
          "Payments aren't set up yet; ask an administrator",
        );
      },
    });

    await typePrice(user, '25');
    await user.selectOptions(currencyField(), 'EUR');
    await user.click(save());

    expect(
      await screen.findByText("Couldn't save the price"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Payments aren't set up yet; ask an administrator"),
    ).toBeInTheDocument();
    expect(priceField()).toHaveValue('25');
    expect(currencyField()).toHaveValue('EUR');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('sends the typed price again on Save after a failure', async () => {
    const sent: unknown[] = [];
    const { user } = renderForm(1999, 'GBP', {
      'course.setPrice': (input: unknown) => {
        sent.push(input);
        if (sent.length === 1) {
          throw new ApiError('INTERNAL_SERVER_ERROR', 'Try again');
        }
        return {};
      },
    });

    await typePrice(user, '25');
    await user.click(save());
    await screen.findByText("Couldn't save the price");
    await user.click(save());

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[1]).toMatchObject({ priceAmount: 2500 });
  });
});
