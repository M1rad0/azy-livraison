import { useCallback, useEffect, useRef, useState } from 'react'
import type { DatedOperationPackage } from '../../api/admin'
import { errorMessage } from './adminHelpers'

/** Date-independent queues: refresh and search must never restore an older result. */
export function usePackageFollowUp<T extends DatedOperationPackage>(
  accessToken: string,
  list: (token: string, query: string, signal: AbortSignal) => Promise<T[]>,
) {
  const [items, setItems] = useState<T[]>([])
  const [query, setQuery] = useState('')
  const [appliedQuery, setAppliedQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string>()
  const current = useRef<AbortController | null>(null)

  const load = useCallback(async () => {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setLoading(true)
    setError(undefined)
    try {
      const loaded = await list(accessToken, appliedQuery, controller.signal)
      if (!controller.signal.aborted) setItems(loaded)
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [accessToken, appliedQuery, list])

  useEffect(() => {
    void load()
    return () => current.current?.abort()
  }, [load])

  function remove(packageId: string) {
    setItems((previous) => previous.filter((item) => item.package.packageId !== packageId))
  }

  return { items, query, setQuery, appliedQuery, setAppliedQuery, loading, error, setError, load, remove }
}
