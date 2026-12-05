import type { CSSProperties } from 'react'
import { rs } from '../lib/format'

/** Place an element on the 35 × 20 board, in cell units (pairs with the `.at` class). */
export const at = (x: number, y: number, w: number, h: number) =>
  ({ ['--x' as string]: x, ['--y' as string]: y, ['--w' as string]: w, ['--h' as string]: h }) as CSSProperties

/** ₹ with a true minus sign for negatives: −₹3,630. */
export const signed = (v: number) => (v < 0 ? `−${rs(-v)}` : rs(v))
