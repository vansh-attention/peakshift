import type { ReactNode } from 'react'

/** A row (or column) of hairline cells; at most one cell is the deep-teal plane that carries the answer. */
export function StatBand({ children, vertical, className }: { children: ReactNode; vertical?: boolean; className?: string }) {
  return <div className={`stat-band${vertical ? ' vertical' : ''}${className ? ` ${className}` : ''}`}>{children}</div>
}

/** plane: the answering cell (claim or winning figure). quiet: a comparison figure set in muted ink. */
export function StatCell({ children, label, plane, quiet, className }: {
  children: ReactNode; label?: ReactNode; plane?: boolean; quiet?: boolean; className?: string
}) {
  return (
    <div className={`stat-cell${plane ? ' plane' : ''}${quiet ? ' quiet' : ''}${className ? ` ${className}` : ''}`}>
      {children}
      {label != null && <span className="meta">{label}</span>}
    </div>
  )
}
