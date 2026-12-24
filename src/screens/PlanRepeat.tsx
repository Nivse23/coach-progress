// Повторить назначенную тренировку на другие дни: отмечаем дни в календаре
import { useState } from 'react'
import { addDays, db, newId, today } from '../db'
import { IconBack, IconChevron } from '../icons'
import { fmtDay, planId } from '../plans'
import { confirmAsk, haptic } from '../telegram'
import type { Plan } from '../types'
import { useBack } from '../useBack'

const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`

const plural = (n: number) => {
  const a = n % 10
  const b = n % 100
  return a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дня' : 'дней'
}

export default function PlanRepeat({
  plan,
  plans,
  onClose,
  onSaved,
}: {
  plan: Plan
  plans: Plan[]
  onClose: () => void
  onSaved: () => void
}) {
  const from = plan.date > today() ? plan.date : today()
  const [ym, setYm] = useState({ y: +from.slice(0, 4), m: +from.slice(5, 7) - 1 })
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  useBack(onClose)

  const busyDays = new Set(plans.map((p) => p.date))
  const days = new Date(ym.y, ym.m + 1, 0).getDate()
  const shift = (new Date(ym.y, ym.m, 1).getDay() + 6) % 7
  const title = new Date(ym.y, ym.m, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  const go = (n: number) => {
    const d = new Date(ym.y, ym.m + n, 1)
    setYm({ y: d.getFullYear(), m: d.getMonth() })
  }

  function toggle(d: string) {
    haptic()
    setPicked((s) => {
      const n = new Set(s)
      if (!n.delete(d)) n.add(d)
      return n
    })
  }

  // Тот же день недели, ближайшие 4 недели
  function weekly() {
    const next: string[] = []
    for (let d = addDays(plan.date, 7); next.length < 4; d = addDays(d, 7)) if (d >= today()) next.push(d)
    setPicked((s) => new Set([...s, ...next]))
    haptic()
  }

  async function save() {
    const clash = [...picked].filter((d) => busyDays.has(d)).length
    if (clash && !(await confirmAsk(`На ${clash} ${plural(clash)} тренировка уже назначена. Заменить?`))) return
    setBusy(true)
    try {
      for (const date of picked)
        await db.savePlan({
          ...plan,
          id: planId(plan.clientId, date),
          date,
          items: plan.items.map((i) => ({ ...i, id: newId() })),
        })
      haptic('success')
      onSaved()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheet" role="dialog" aria-label="Повторить тренировку">
      <div className="sheet-head">
        <div className="grow">
          <div className="eyebrow">{fmtDay(plan.date)}</div>
          <h2>Повторить на дни</h2>
        </div>
        <button className="btn small" onClick={onClose}>
          Закрыть
        </button>
      </div>
      <button className="btn block" style={{ marginBottom: 12 }} onClick={weekly}>
        Каждую неделю, 4 недели вперёд
      </button>
      <div className="card">
        <div className="cal-head">
          <button className="icon" onClick={() => go(-1)} aria-label="Предыдущий месяц">
            <IconBack />
          </button>
          <b>{title[0].toUpperCase() + title.slice(1)}</b>
          <button className="icon" onClick={() => go(1)} aria-label="Следующий месяц">
            <IconChevron />
          </button>
        </div>
        <div className="cal">
          {WEEK.map((w) => (
            <span key={w} className="cal-w">
              {w}
            </span>
          ))}
          {Array.from({ length: days }, (_, k) => {
            const d = iso(ym.y, ym.m, k + 1)
            const cls = ['cal-d', picked.has(d) && 'on', busyDays.has(d) && 'has', d === today() && 'now'].filter(Boolean).join(' ')
            return (
              <button
                key={d}
                className={cls}
                style={k === 0 ? { gridColumnStart: shift + 1 } : undefined}
                disabled={d < today() || d === plan.date}
                aria-pressed={picked.has(d)}
                onClick={() => toggle(d)}
              >
                {k + 1}
              </button>
            )
          })}
        </div>
        <p className="muted small" style={{ margin: '10px 0 0' }}>
          Точкой отмечены дни, где тренировка уже есть.
        </p>
      </div>
      <button className="btn primary block" disabled={!picked.size || busy} onClick={save}>
        {picked.size ? `Назначить на ${picked.size} ${plural(picked.size)}` : 'Выберите дни'}
      </button>
    </div>
  )
}
