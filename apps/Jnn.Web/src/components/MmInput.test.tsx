import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { MmInput } from './MmInput';

function type(value: number | null, text: string, onCommit = vi.fn(), placeholder?: string) {
  cleanup();
  const { getByTestId } = render(<MmInput testId="mm" label="x" value={value} onCommit={onCommit} placeholder={placeholder} />);
  const input = getByTestId('mm') as HTMLInputElement;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
  return { input, onCommit };
}

describe('MmInput', () => {
  it('shows and reads millimetres, however thousands are written', () => {
    for (const text of ['2000', '2 000', '2,000', '2.000']) expect(type(1.2, text).onCommit).toHaveBeenLastCalledWith(2);
    expect(type(1.2, '-400').onCommit).toHaveBeenLastCalledWith(-0.4);
    expect(type(1.2, '1200').onCommit).not.toHaveBeenCalled();
  });

  it('goes back when the entry is no number or not possible', () => {
    expect(type(1.2, 'abc').input.value).toBe('1200');
    expect(type(1.2, '').input.value).toBe('1200');
    expect(type(1.2, '5', vi.fn(() => false)).input.value).toBe('1200');
  });

  it('can be emptied when that means something', () => {
    expect(type(3, '', vi.fn(), 'all').onCommit).toHaveBeenLastCalledWith(null);
    expect(type(null, '', vi.fn(), 'all').onCommit).not.toHaveBeenCalled();
  });
});
