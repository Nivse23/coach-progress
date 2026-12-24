// Программа: назначенные тренировки по дням
import { useEffect, useState } from 'react'
import { useCloudVersion } from './cloud'
import { db } from './db'
import type { Plan, PlanItem } from './types'

export const planId = (clientId: string, date: string) => `${clientId}_${date}`

/** «4 × 8–10 · 60 кг» */
export const fmtTarget = (i: PlanItem) => {
  const main = i.reps.trim() ? `${i.sets} × ${i.reps.trim()}` : `${i.sets} подх.`
  return i.weight.trim() ? `${main} · ${i.weight.trim()} кг` : main
}

export const fmtDay = (d: string) => {
  const s = new Date(d + 'T00:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return s[0].toUpperCase() + s.slice(1)
}

/** Программы нескольких учеников; обновляются, когда из облака приходят изменения */
export function usePlans(ids: string[]) {
  const [byClient, setBy] = useState<Record<string, Plan[]>>({})
  const version = useCloudVersion()
  const key = ids.join(',')
  const reload = () =>
    Promise.all(ids.map((id) => db.listPlans(id))).then((ls) => setBy(Object.fromEntries(ids.map((id, i) => [id, ls[i]]))))
  useEffect(() => void reload(), [key, version])
  const planOf = (clientId: string, date: string) => byClient[clientId]?.find((p) => p.date === date)
  return { byClient, planOf, reload }
}
