import { applyAmountKey } from '../amountKeypad';

const type = (keys: string[]) => keys.reduce((acc, k) => applyAmountKey(acc, k), '');

describe('applyAmountKey', () => {
  it('appends digits', () => {
    expect(type(['1', '2', '5'])).toBe('125');
  });

  it('does not keep a leading zero before another digit', () => {
    expect(type(['0', '5'])).toBe('5');
    expect(type(['0', '0'])).toBe('0');
  });

  it('starts a decimal with 0 when the separator is the first key', () => {
    expect(type([','])).toBe('0,');
  });

  it('accepts a single separator', () => {
    expect(type(['1', ',', '5', ','])).toBe('1,5');
  });

  it('limits the decimals to two', () => {
    expect(type(['1', ',', '2', '3', '4'])).toBe('1,23');
  });

  it('limits the total length', () => {
    expect(type(Array(20).fill('9')).length).toBe(12);
  });

  it('deletes the last character and tolerates an empty value', () => {
    expect(applyAmountKey('12,5', 'back')).toBe('12,');
    expect(applyAmountKey('1', 'back')).toBe('');
    expect(applyAmountKey('', 'back')).toBe('');
  });

  it('ignores unknown keys', () => {
    expect(applyAmountKey('12', 'x')).toBe('12');
  });
});
