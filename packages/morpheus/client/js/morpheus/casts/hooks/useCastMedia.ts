import { useCallback, useState } from 'react'

// A URL may represent several authored casts. Registrations belong to the
// mounted cast, so leaving and re-entering a scene never reuses a detached DOM
// element, including an old decoder's completed frame.
export default function useCastMedia<T>() {
  const [media, setMedia] = useState<ReadonlyMap<number, T>>(new Map())
  const register = useCallback((castId: number, element: T | null) => {
    setMedia((previous) => {
      if (
        element === null
          ? !previous.has(castId)
          : previous.get(castId) === element
      )
        return previous
      const next = new Map(previous)
      if (element === null) next.delete(castId)
      else next.set(castId, element)
      return next
    })
  }, [])
  return [media, register] as const
}
