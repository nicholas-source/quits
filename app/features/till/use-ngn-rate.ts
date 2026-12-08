import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { fetchNgnRate, rateStatus, RateStatus } from '@/features/till/rate'

/** The live USDC/NGN rate, refreshed every 30 s, with the status the till acts on. */
export function useNgnRate(): RateStatus {
  const query = useQuery({
    queryKey: ['ngn-rate'],
    queryFn: () => fetchNgnRate(),
    refetchInterval: 30_000,
    retry: 1,
  })
  // Re-evaluate the age between fetches, so a rate goes stale on screen even while offline.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])
  return rateStatus(query.data, query.isError, Math.max(now, query.dataUpdatedAt))
}
