// Ученик выполняет тренировку: отмечает подходы, в конце ставит оценку
import { useEffect, useRef, useState } from 'react'
import { syncNow } from '../cloud'
import { db } from '../db'
import { IconCheck, IconPlus } from '../icons'
import { fmtDay, fmtTarget, planId, RATINGS } from '../plans'
import { confirmAsk, haptic } from '../telegram'
import type { Feedback, Plan, PlanItem, Rating, WorkoutExercise, WorkoutSet } from '../types'
import { countDone, isDone } from '../workoutStats'
import { TechniqueButton } from './TechniqueCard'
import { emptySet } from './workoutParts'

/** Программа + то, что уже записано: недостающие упражнения добавляем пустыми подходами */
export function mergePlan(plan: Plan | undefined, saved: WorkoutExercise[]): WorkoutExercise[] {
  const extra = (plan?.items ?? [])
    .filter((i) => !saved.some((e) => e.name === i.name))
    .map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      sets: Array.from({ length: +i.sets || 1 }, emptySet),
    }))
  return [...saved, ...extra]
}

/** Что подставить в повторы одним касанием. Для «8–10» сам ученик вписывает, сколько вышло */
const plannedReps = (reps = '') => ((reps.match(/\d+/g) ?? []).length > 1 ? '' : reps.trim())

function SetRow({ n, set, goal, onChange }: { n: number; set: WorkoutSet; goal?: PlanItem; onChange: (s: WorkoutSet) => void }) {
  const reps = useRef<HTMLInputElement>(null)
  const done = isDone(set)

  function tick() {
    if (done) {
      haptic()
      return onChange({ ...set, done: false })
    }
    const r = set.r.trim() || plannedReps(goal?.reps)
    if (!r && goal?.reps.trim()) {
      haptic('error')
      reps.current?.focus()
      return
    }
    haptic('success')
    onChange({ w: set.w.trim() || goal?.weight || '', r, done: true })
  }

  return (
    <div className={done ? 'set-row done' : 'set-row'}>
      <span className="set-n">{n}</span>
      <input
        inputMode="decimal"
        aria-label={`Подход ${n}, вес`}
        placeholder={goal?.weight || '—'}
        value={set.w}
        maxLength={12}
        onChange={(e) => onChange({ ...set, w: e.target.value, done })}
      />
      <input
        ref={reps}
        inputMode="numeric"
        aria-label={`Подход ${n}, повторы`}
        placeholder={goal?.reps || '—'}
        value={set.r}
        maxLength={12}
        onChange={(e) => {
          const r = e.target.value
          // Вписал повторы — подход сделан; вес, если не указан свой, берём из программы
          onChange({ w: set.w.trim() || !r.trim() ? set.w : goal?.weight || '', r, done: !!r.trim() })
        }}
      />
      <button className={done ? 'tick on' : 'tick'} onClick={tick} aria-label={`Подход ${n} сделан`} aria-pressed={done}>
        <IconCheck />
      </button>
    </div>
  )
}

export default function StudentDay({
  clientId,
  date,
  title,
  plan,
  saved,
  feedback,
  onChange,
  onFeedback,
}: {
  clientId: string
  date: string
  title: string
  plan?: Plan
  saved: WorkoutExercise[]
  feedback?: Feedback
  onChange: (exs: WorkoutExercise[]) => void
  onFeedback: () => void
}) {
  const exs = mergePlan(plan, saved)
  const { done, total } = countDone(exs)
  const [editing, setEditing] = useState(false)
  const [rating, setRating] = useState<Rating | undefined>(feedback?.rating)
  const [comment, setComment] = useState(feedback?.comment ?? '')
  const [error, setError] = useState('')
  const finished = !!feedback && !editing

  // Пока тренировка открыта, чаще сверяемся с облаком: тренер может менять её в это же время
  useEffect(() => {
    if (finished) return
    const t = setInterval(() => document.visibilityState === 'visible' && syncNow(), 15_000)
    return () => clearInterval(t)
  }, [finished])

  const setSets = (id: string, sets: WorkoutSet[]) => onChange(exs.map((e) => (e.id === id ? { ...e, sets } : e)))

  async function finish() {
    if (!rating) {
      setError('Отметьте, как прошла тренировка')
      return haptic('error')
    }
    if (!done && !(await confirmAsk('Ни один подход не отмечен. Всё равно завершить?'))) return
    try {
      await db.saveFeedback({
        id: planId(clientId, date),
        clientId,
        date,
        rating,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      })
      setError('')
      setEditing(false)
      haptic('success')
      onFeedback()
    } catch (e) {
      setError(`Не сохранилось: ${(e as Error).message}`)
    }
  }

  if (finished) {
    const r = RATINGS[feedback.rating]
    return (
      <section className="card plan-today center">
        <div className="eyebrow accent">Тренировка завершена</div>
        <div className="rate-big">{r.icon}</div>
        <b>
          {r.label} · {done} из {total} подх.
        </b>
        {feedback.comment && <p className="muted pre" style={{ margin: '6px 0 0' }}>{feedback.comment}</p>}
        <button className="btn small" style={{ marginTop: 12 }} onClick={() => setEditing(true)}>
          Изменить
        </button>
      </section>
    )
  }

  return (
    <>
      <section className="card plan-today">
        <div className="cat-title">
          <div>
            <div className="eyebrow accent">{title}</div>
            <h2>{fmtDay(date)}</h2>
          </div>
          <span className="tag">
            {done} из {total}
          </span>
        </div>
        {plan?.note && <p className="plan-note pre">{plan.note}</p>}
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Сделали подход — нажмите галочку. Если вес или повторы другие, впишите свои.
        </p>
      </section>

      {exs.map((e) => {
        const goal = plan?.items.find((i) => i.name === e.name)
        return (
          <section key={e.id} className="card ex-card">
            <div className="ex-head">
              <div className="grow">
                <div className="ex-name">{e.name}</div>
                {goal && <div className="plan-target">{fmtTarget(goal)}</div>}
                {goal?.note && <div className="muted small pre">{goal.note}</div>}
              </div>
              <TechniqueButton name={e.name} />
            </div>
            <div className="sets st-sets">
              <div className="set-row set-head">
                <span>#</span>
                <span>Вес, кг</span>
                <span>Повторы</span>
                <span />
              </div>
              {e.sets.map((s, i) => (
                <SetRow
                  key={i}
                  n={i + 1}
                  set={s}
                  goal={goal}
                  onChange={(v) => setSets(e.id, e.sets.map((x, j) => (j === i ? v : x)))}
                />
              ))}
            </div>
            {e.sets.length < 30 && (
              <button className="btn small block" onClick={() => setSets(e.id, [...e.sets, emptySet()])}>
                <IconPlus /> Ещё подход
              </button>
            )}
          </section>
        )
      })}

      <section className="card">
        <h2>Как прошла тренировка?</h2>
        <div className="rate">
          {(Object.keys(RATINGS) as Rating[]).map((k) => (
            <button
              key={k}
              className={rating === k ? 'on' : ''}
              aria-pressed={rating === k}
              onClick={() => {
                haptic()
                setRating(k)
                setError('')
              }}
            >
              <span>{RATINGS[k].icon}</span>
              {RATINGS[k].label}
            </button>
          ))}
        </div>
        <div className="form">
          <textarea
            rows={2}
            maxLength={1000}
            placeholder="Комментарий тренеру (необязательно)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {error && <div className="export-msg error">{error}</div>}
          <button className="btn primary block" onClick={finish}>
            Завершить тренировку
          </button>
        </div>
      </section>
    </>
  )
}
