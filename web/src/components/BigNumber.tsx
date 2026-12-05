/** Grid-built display numeral: set on the construction grid, and rebuilt cell by cell when the value changes. */
export function BigNumber({ value, size = 'xl', label }: { value: string; size?: 'xl' | 'l'; label?: string }) {
  return (
    <div className={`bignum ${size}`} aria-live="polite" aria-label={label ? `${label}: ${value}` : value}>
      <span key={value} className="bn-v">{value}</span>
    </div>
  )
}
