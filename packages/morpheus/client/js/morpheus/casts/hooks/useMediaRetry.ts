import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'

type Retry = () => void
export const MediaRetryContext = createContext<
  ((retry: Retry) => () => void) | null
>(null)

// Retry just the failed resources. Unmounting a cast also withdraws its error,
// so a stale failure cannot restart a movie in another scene or save slot.
export function useMediaRetry() {
  const register = useContext(MediaRetryContext)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  useEffect(() => {
    if (!failed || !register) return
    return register(() => {
      setFailed(false)
      setAttempt((value) => value + 1)
    })
  }, [failed, register])
  return { attempt, fail }
}

export function useStageRetries() {
  const [retries, setRetries] = useState<Retry[]>([])
  const register = useCallback((retry: Retry) => {
    setRetries((current) => [...current, retry])
    return () =>
      setRetries((current) => current.filter((item) => item !== retry))
  }, [])
  return {
    register,
    failed: retries.length > 0,
    retry: () => retries.forEach((retry) => retry()),
  }
}
