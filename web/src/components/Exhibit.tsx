import type { ReactNode } from 'react'

export function Exhibit({ no, title, source, notes, children, full, wide }: {
  no: string; title: string; source?: ReactNode; notes?: ReactNode; children: ReactNode; full?: boolean; wide?: boolean
}) {
  return (
    <section className="exhibit" aria-labelledby={`ex-${no}`}>
      <div className="ex-head">
        <span className="ex-no">Exhibit {no}</span>
        <h2 id={`ex-${no}`}>{title}</h2>
      </div>
      <div className={`ex-body${full || !notes ? ' full' : wide ? ' wide-notes' : ''}`}>
        <div>
          {children}
          {source && <div className="ex-src">Source: {source}</div>}
        </div>
        {notes && <aside className="margin-notes">{notes}</aside>}
      </div>
    </section>
  )
}
