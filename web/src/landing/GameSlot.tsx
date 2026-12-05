import { lazy, Suspense, type ComponentType } from 'react'

export type GameProps = { initialDate?: string; onNavigate?: (hash: string) => void; onInteract?: (active: boolean) => void }

// The game lives in src/game (built in parallel). import.meta.glob resolves to {} until the file exists,
// so the landing and the console build and run with or without it.
const modules = import.meta.glob<{ Game: ComponentType<GameProps> }>('../game/Game.tsx')
const load = modules['../game/Game.tsx']
export const LazyGame = load ? lazy(() => load().then((m) => ({ default: m.Game }))) : null

/** The "Beat the algorithm" section of the landing: not pinned, so the board never moves under the pointer. */
export function GameSlot({ date, go, onInteract }: { date?: string; go: (hash: string) => void; onInteract?: (active: boolean) => void }) {
  return (
    <div className="lp-game">
      {LazyGame ? (
        <Suspense fallback={<div className="lp-game-wait" />}>
          <LazyGame initialDate={date} onNavigate={go} onInteract={onInteract} />
        </Suspense>
      ) : (
        <div className="lp-game-wait"><p>The game loads here.</p></div>
      )}
    </div>
  )
}
