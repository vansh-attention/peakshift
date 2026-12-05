import type { CSSProperties, ReactNode } from 'react'

/** The viewfinder frame: a hairline box with four square corner handles, around the one object a screen is about.
 *  `dark` switches to ground-coloured handles for abyss fields; `bare` drops the hairline and keeps the corners. */
export function Bracket({ children, dark, bare, className, style, as: Tag = 'div' }: {
  children?: ReactNode; dark?: boolean; bare?: boolean; className?: string; style?: CSSProperties
  as?: 'div' | 'section' | 'figure'
}) {
  return (
    <Tag className={`bracket${dark ? ' on-dark' : ''}${bare ? ' bare' : ''}${className ? ` ${className}` : ''}`} style={style}>
      <i className="bk tl" aria-hidden /><i className="bk tr" aria-hidden />
      <i className="bk bl" aria-hidden /><i className="bk br" aria-hidden />
      {children}
    </Tag>
  )
}
