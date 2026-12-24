import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../test/axe.ts';
import { Button } from './button.tsx';
import { Dialog, DialogClose } from './dialog.tsx';

function renderDialog(onOpenChange?: (open: boolean) => void) {
  render(
    <>
      <Dialog
        trigger={<Button>Revoke access</Button>}
        title="Revoke access?"
        description="They will lose access to this dataset."
        onOpenChange={onOpenChange}
      >
        <DialogClose>
          <Button variant="secondary">Cancel</Button>
        </DialogClose>
      </Dialog>
      <Button>Behind the dialog</Button>
    </>
  );
}

async function openWithKeyboard() {
  const user = userEvent.setup();
  await user.tab();
  await user.keyboard('{Enter}');
  return user;
}

test('opens from the keyboard with a name, a description and focus inside', async () => {
  renderDialog();
  await openWithKeyboard();

  const dialog = screen.getByRole('dialog', { name: 'Revoke access?' });
  expect(dialog).toHaveAccessibleDescription('They will lose access to this dataset.');
  expect(dialog).toContainElement(document.activeElement as HTMLElement);
});

test('Tab and Shift+Tab stay inside the dialog', async () => {
  renderDialog();
  const user = await openWithKeyboard();
  const close = screen.getByRole('button', { name: 'Close' });
  const cancel = screen.getByRole('button', { name: 'Cancel' });

  expect(close).toHaveFocus();
  await user.tab();
  expect(cancel).toHaveFocus();
  await user.tab();
  expect(close).toHaveFocus();
  await user.tab({ shift: true });
  expect(cancel).toHaveFocus();
});

test('hides the page behind it from screen readers', async () => {
  renderDialog();
  await openWithKeyboard();

  expect(screen.queryByRole('button', { name: 'Behind the dialog' })).not.toBeInTheDocument();
});

test('Escape closes it and returns focus to the button that opened it', async () => {
  const onOpenChange = vi.fn();
  renderDialog(onOpenChange);
  const user = await openWithKeyboard();

  await user.keyboard('{Escape}');

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Revoke access' })).toHaveFocus();
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
});

test.each(['Close', 'Cancel'])('the %s button closes it and returns focus', async (name) => {
  renderDialog();
  const user = await openWithKeyboard();

  screen.getByRole('button', { name }).focus();
  await user.keyboard('{Enter}');

  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Revoke access' })).toHaveFocus();
});

test('has no accessibility problems, open or closed', async () => {
  renderDialog();
  await expectNoAxeProblems();
  await openWithKeyboard();
  await expectNoAxeProblems();
});
