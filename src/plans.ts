// Программа: назначенные тренировки по дням
import { useEffect, useState } from 'react'
import { useCloudVersion } from './cloud'
import { db } from './db'
import type { Feedback, Plan, PlanItem, Rating } from './types'

export const RATINGS: Record<Rating, { icon: string; label: string }> = {
  bad: { icon: '😣', label: 'Плохо' },
  ok: { icon: '😐', label: 'Нормально' },
  good: { icon: '💪', label: 'Хорошо' },
}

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

/** Оценки ученика по дням */
export function useFeedback(clientId: string | undefined) {
  const [list, setList] = useState<Feedback[]>([])
  const version = useCloudVersion()
  const reload = () => (clientId ? db.listFeedback(clientId).then(setList) : Promise.resolve())
  useEffect(() => void reload(), [clientId, version])
  return { feedbackOf: (date: string) => list.find((f) => f.date === date), reload }
}
