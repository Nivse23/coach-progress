// Назначить ученику тренировку на день: упражнения, подходы, повторы, вес
import { useState } from 'react'
import { db, newId } from '../db'
import { IconClose, IconPlus, IconUp } from '../icons'
import { planId } from '../plans'
import { confirmAsk, haptic } from '../telegram'
import type { Plan, PlanItem, Workout } from '../types'
import { useBack } from '../useBack'
import { fmtSets } from '../workoutStats'
import ExercisePicker from './ExercisePicker'
import { catName, prevOf } from './workoutParts'

export default function PlanEditor({
  clientId,
  plan,
  initialDate,
  plans,
  workouts,
  onClose,
  onSaved,
}: {
  clientId: string
  /** Нет — назначаем новую */
  plan?: Plan
  initialDate: string
  plans: Plan[]
  workouts: Workout[]
  onClose: () => void
  onSaved: () => void
}) {
  const [date, setDate] = useState(plan?.date ?? initialDate)
  const [note, setNote] = useState(plan?.note ?? '')
  const [items, setItems] = useState<PlanItem[]>(plan?.items ?? [])
  const [picker, setPicker] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  async function close() {
    if (dirty && !(await confirmAsk('Закрыть без сохранения? Изменения пропадут.'))) return
    onClose()
  }
  useBack(close)

  const change = (next: (list: PlanItem[]) => PlanItem[]) => {
    setItems(next)
    setDirty(true)
    setError('')
  }
  const update = (id: string, patch: Partial<PlanItem>) => change((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)))

  function add(name: string, category: string) {
    // Подставляем то, что назначали для этого упражнения в прошлый раз
    const last = [...plans].reverse().flatMap((p) => p.items).find((i) => i.name === name)
    change((list) => [
      ...list,
      { id: newId(), name, category, sets: last?.sets ?? '3', reps: last?.reps ?? '10', weight: last?.weight ?? '' },
    ])
  }

  function moveUp(idx: number) {
    change((old) => {
      const list = [...old]
      ;[list[idx - 1], list[idx]] = [list[idx], list[idx - 1]]
      return list
    })
  }

  async function save() {
    const fail = (text: string) => {
      setError(text)
      haptic('error')
    }
    if (!date) return fail('Выберите дату')
    if (!items.length) return fail('Добавьте хотя бы одно упражнение')
    const bad = items.find((i) => !/^\d{1,2}$/.test(i.sets.trim()) || +i.sets < 1 || +i.sets > 30)
    if (bad) return fail(`«${bad.name}»: укажите число подходов от 1 до 30`)

    const taken = date !== plan?.date && plans.some((p) => p.date === date)
    if (taken && !(await confirmAsk('На этот день тренировка уже назначена. Заменить её?'))) return
    setBusy(true)
    try {
      await db.savePlan({
        id: planId(clientId, date),
        clientId,
        date,
        ...(note.trim() ? { note: note.trim() } : {}),
        items: items.map(({ note: n, ...i }) => ({
          ...i,
          sets: String(+i.sets),
          reps: i.reps.trim(),
          weight: i.weight.trim(),
          ...(n?.trim() ? { note: n.trim() } : {}),
        })),
      })
      if (plan && plan.date !== date) await db.deletePlan(plan.id)
      haptic('success')
      onSaved()
    } catch (e) {
      fail(`Не сохранилось: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="sheet" role="dialog" aria-label="Назначить тренировку">
      <div className="sheet-head">
        <h2>{plan ? 'Изменить тренировку' : 'Назначить тренировку'}</h2>
        <button className="btn small" onClick={close}>
          Закрыть
        </button>
      </div>

      <div className="card form">
        <label>
          День
          <input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              setDirty(true)
            }}
          />
        </label>
        <label>
          Комментарий ученику
          <textarea
            rows={2}
            placeholder="Например: разминка 10 минут, отдых 90 секунд"
            value={note}
            onChange={(e) => {
              setNote(e.target.value)
              setDirty(true)
            }}
          />
        </label>
      </div>

      {items.map((i, idx) => {
        const prev = prevOf(workouts, date || '9999', i.name)
        return (
          <div key={i.id} className="card ex-card">
            <div className="ex-head">
              <div className="grow">
                <div className="eyebrow">{catName(i.category)}</div>
                <div className="ex-name">{i.name}</div>
                {prev && <div className="muted small">Прошлый раз: {fmtSets(prev.sets)}</div>}
              </div>
              {idx > 0 && (
                <button className="icon" onClick={() => moveUp(idx)} aria-label="Поднять выше">
                  <IconUp />
                </button>
              )}
              <button className="icon" onClick={() => change((list) => list.filter((x) => x.id !== i.id))} aria-label="Убрать упражнение">
                <IconClose />
              </button>
            </div>
            <div className="form">
              <div className="row3">
                <label>
                  Подходы
                  <input inputMode="numeric" value={i.sets} onChange={(e) => update(i.id, { sets: e.target.value })} />
                </label>
                <label>
                  Повторы
                  <input placeholder="8–10" value={i.reps} onChange={(e) => update(i.id, { reps: e.target.value })} />
                </label>
                <label>
                  Вес, кг
                  <input inputMode="decimal" placeholder="—" value={i.weight} onChange={(e) => update(i.id, { weight: e.target.value })} />
                </label>
              </div>
              <input
                placeholder="Подсказка к упражнению (необязательно)"
                value={i.note ?? ''}
                onChange={(e) => update(i.id, { note: e.target.value })}
              />
            </div>
          </div>
        )
      })}

      <button className="btn block" onClick={() => setPicker(true)}>
        <IconPlus /> Добавить упражнение
      </button>

      <div className="sticky-bottom">
        {error && <div className="export-msg error center" style={{ marginBottom: 8 }}>{error}</div>}
        <button className="btn primary block" disabled={busy} onClick={save}>
          {busy ? 'Сохраняю…' : 'Сохранить'}
        </button>
      </div>

      {picker && <ExercisePicker added={new Set(items.map((i) => i.name))} onAdd={add} onClose={() => setPicker(false)} />}
    </div>
  )
}
