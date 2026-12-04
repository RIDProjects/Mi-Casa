/** Longest amount string the keypad accepts (digits plus the separator). */
export const MAX_AMOUNT_LENGTH = 12;
const MAX_DECIMALS = 2;

/**
 * Applies one keypad key to the amount typed so far. Keys: '0'-'9', ',' (decimal separator) and
 * 'back'. The result is always a valid partial amount: one separator, at most two decimals, no
 * leading zero before another digit.
 */
export function applyAmountKey(current: string, key: string): string {
  if (key === 'back') return current.slice(0, -1);
  if (key === ',') {
    if (current.includes(',') || current.length >= MAX_AMOUNT_LENGTH) return current;
    return current === '' ? '0,' : `${current},`;
  }
  if (!/^\d$/.test(key) || current.length >= MAX_AMOUNT_LENGTH) return current;
  const separator = current.indexOf(',');
  if (separator >= 0 && current.length - separator - 1 >= MAX_DECIMALS) return current;
  if (current === '0') return key;
  return current + key;
}
