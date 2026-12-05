import { GridNumber } from './GridNumber'

/** Display numeral for the console: drawn as cells on the 5×7 matrix (GridNumber), rebuilt column by column
 *  when the value changes. The cell scales with the viewport so ₹1,23,456 still fits a 340px notes column. */
export function BigNumber({ value, size = 'xl', label }: { value: string; size?: 'xl' | 'l'; label?: string }) {
  const cell = size === 'xl' ? 'clamp(5px, 0.5vw, 8px)' : 'clamp(4px, 0.36vw, 6px)'
  return (
    <div className="bignum" aria-live="polite">
      <GridNumber value={value} cell={cell} tone="ink" label={label ? `${label}: ${value}` : value} />
    </div>
  )
}
