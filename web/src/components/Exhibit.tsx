import type { ReactNode } from 'react'

/** A console exhibit: the title states the finding (no number or kicker above it), then the figure, a mono source line
 *  under it, and an optional notes margin. `no` only keys the heading id for aria-labelledby; it is not printed. */
export function Exhibit({ no, title, source, notes, children, full, wide }: {
  no: string; title: string; source?: ReactNode; notes?: ReactNode; children: ReactNode; full?: boolean; wide?: boolean
}) {
  const id = `ex-${no}`
  return (
    <section className="exhibit" aria-labelledby={id}>
      <div className="ex-head">
        <h2 id={id}>{title}</h2>
      </div>
      <div className={`ex-body${full || !notes ? ' full' : wide ? ' wide-notes' : ''}`}>
        <div>
          {children}
          {source && <p className="ex-src"><span className="ex-src-k">Source</span>{source}</p>}
        </div>
        {notes && <aside className="margin-notes">{notes}</aside>}
      </div>
    </section>
  )
}
