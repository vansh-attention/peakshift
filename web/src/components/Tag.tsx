import type { CSSProperties, ReactNode } from 'react'

export type TagDir = 'left' | 'right' | 'up' | 'down' | 'none'
const ROT: Record<Exclude<TagDir, 'none'>, number> = { right: 0, down: 90, left: 180, up: 270 }

/** Drawn arrow (not a text glyph), one stroke weight everywhere. */
export function Arrow({ dir = 'right', className }: { dir?: Exclude<TagDir, 'none'>; className?: string }) {
  return (
    <svg className={className ?? 'arw'} viewBox="0 0 14 10" aria-hidden style={{ transform: `rotate(${ROT[dir]}deg)` }}>
      <path d="M0 5h12M8 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="square" />
    </svg>
  )
}

/** A boxed mono label that points at what it names ("→ ₹10,000 cap"). */
export function Tag({ children, dir = 'right', tone, className, style }: {
  children: ReactNode; dir?: TagDir; tone?: 'coral' | 'teal' | 'on-dark'; className?: string; style?: CSSProperties
}) {
  return (
    <span className={`tag${tone ? ` ${tone}` : ''}${className ? ` ${className}` : ''}`} style={style}>
      {dir !== 'none' && <Arrow dir={dir} />}
      <span>{children}</span>
    </span>
  )
}
