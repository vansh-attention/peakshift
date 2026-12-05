import { useEffect, useRef, useState } from 'react'

/** Fetch with abort + debounce; keeps the previous value while loading (no layout jump). */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[], delay = 0) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  fnRef.current = fn
  useEffect(() => {
    const ctl = new AbortController()
    setLoading(true)
    const t = setTimeout(() => {
      fnRef.current(ctl.signal)
        .then((d) => { setData(d); setError(null) })
        .catch((e) => { if (!ctl.signal.aborted) setError(String(e.message ?? e)) })
        .finally(() => { if (!ctl.signal.aborted) setLoading(false) })
    }, delay)
    return () => { clearTimeout(t); ctl.abort() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error, loading }
}
