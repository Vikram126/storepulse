import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { expectNoAxeProblems } from '../test/axe.ts';
import { FormField } from './form-field.tsx';

test('the label names the control and focuses it when clicked', async () => {
  const user = userEvent.setup();
  render(<FormField label="Reason">{(control) => <input {...control} />}</FormField>);

  await user.click(screen.getByText('Reason'));

  expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveFocus();
});

test('the hint and error describe the control', () => {
  render(
    <FormField label="Reason" hint="One sentence is enough." error="Enter a reason." required>
      {(control) => <textarea {...control} />}
    </FormField>
  );

  const control = screen.getByRole('textbox', { name: 'Reason (required)' });
  expect(control).toBeRequired();
  expect(control).toBeInvalid();
  expect(control).toHaveAccessibleDescription('One sentence is enough. Error: Enter a reason.');
  expect(screen.getByRole('alert')).toHaveTextContent('Error: Enter a reason.');
});

test('a field without an error is not marked as invalid', () => {
  render(<FormField label="Reason">{(control) => <input {...control} />}</FormField>);

  const control = screen.getByRole('textbox');
  expect(control).toBeValid();
  expect(control).not.toHaveAttribute('aria-describedby');
});

test('a select can be reached and changed with the keyboard', async () => {
  const user = userEvent.setup();
  render(
    <FormField label="Agent">
      {(control) => (
        <select {...control}>
          <option>Store Performance</option>
          <option>Labor and Staffing</option>
        </select>
      )}
    </FormField>
  );

  await user.tab();
  const select = screen.getByRole('combobox', { name: 'Agent' });
  expect(select).toHaveFocus();
  await user.selectOptions(select, 'Labor and Staffing');
  expect(select).toHaveValue('Labor and Staffing');
});

test('has no accessibility problems', async () => {
  render(
    <>
      <FormField label="Name" hint="As shown in the catalog.">
        {(control) => <input {...control} />}
      </FormField>
      <FormField label="Reason" error="Enter a reason." required>
        {(control) => <textarea {...control} />}
      </FormField>
    </>
  );
  await expectNoAxeProblems();
});
