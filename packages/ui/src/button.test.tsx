import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../test/axe.ts';
import { Button } from './button.tsx';

test('works with a click, Enter and Space', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(<Button onClick={onClick}>Save</Button>);

  await user.click(screen.getByRole('button', { name: 'Save' }));
  await user.keyboard('{Enter}');
  await user.keyboard(' ');

  expect(onClick).toHaveBeenCalledTimes(3);
});

test('a disabled button is skipped by Tab and ignores clicks', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(
    <Button disabled onClick={onClick}>
      Save
    </Button>
  );

  await user.tab();
  await user.click(screen.getByRole('button'));

  expect(screen.getByRole('button')).not.toHaveFocus();
  expect(onClick).not.toHaveBeenCalled();
});

test('a loading button keeps focus, says it is loading and ignores clicks', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  const { rerender } = render(<Button onClick={onClick}>Save</Button>);
  await user.tab();

  rerender(
    <Button loading onClick={onClick}>
      Save
    </Button>
  );
  await user.keyboard('{Enter}');

  const button = screen.getByRole('button', { name: 'Save (loading)' });
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(onClick).not.toHaveBeenCalled();
});

test('a loading submit button does not send its form', async () => {
  const user = userEvent.setup();
  const onSubmit = vi.fn();
  render(
    <form onSubmit={onSubmit}>
      <Button type="submit" loading>
        Send
      </Button>
    </form>
  );

  await user.click(screen.getByRole('button'));

  expect(onSubmit).not.toHaveBeenCalled();
});

test('has no accessibility problems', async () => {
  render(
    <>
      <Button>Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="danger">Danger</Button>
      <Button disabled>Disabled</Button>
      <Button loading>Loading</Button>
    </>
  );
  await expectNoAxeProblems();
});
