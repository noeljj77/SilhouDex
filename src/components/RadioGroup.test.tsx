import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { RadioGroup } from './RadioGroup.tsx';

type Letter = 'a' | 'b' | 'c';
const OPTIONS: { value: Letter; label: string }[] = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
];

function Example() {
  const [value, setValue] = useState<Letter>('b');
  return (
    <>
      <RadioGroup label="Letters" options={OPTIONS} value={value} onChange={setValue} />
      <button type="button">After</button>
    </>
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });

describe('RadioGroup', () => {
  it('is one stop for Tab, on the chosen option', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.tab();
    expect(radio('B')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });

  it('moves the choice with the arrow keys, going round at the ends', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.tab();
    for (const [key, name] of [
      ['{ArrowRight}', 'C'],
      ['{ArrowDown}', 'A'],
      ['{ArrowLeft}', 'C'],
      ['{ArrowUp}', 'B'],
      ['{Home}', 'A'],
      ['{End}', 'C'],
    ] as const) {
      await user.keyboard(key);
      expect(radio(name)).toHaveFocus();
      expect(radio(name)).toBeChecked();
    }
  });
});
