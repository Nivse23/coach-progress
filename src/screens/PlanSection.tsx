// Программа ученика у тренера: назначенные тренировки по дням
import { useState } from 'react'
import { addDays, db, today } from '../db'
import { IconPlus } from '../icons'
import { fmtDay } from '../plans'
import { confirmAsk, haptic } from '../telegram'
import type { Feedback, Plan, Workout } from '../types'
import FeedbackLine from './FeedbackLine'
import PlanEditor from './PlanEditor'
import PlanItems from './PlanItems'
import PlanRepeat from './PlanRepeat'

export default function PlanSection({
  clientId,
  plans,
  reload,
  workouts,
  feedbackOf,
}: {
  clientId: string
  plans?: Plan[]
  reload: () => void
  workouts: Workout[]
  feedbackOf: (date: string) => Feedback | undefined
}) {
  const [editing, setEditing] = useState<{ plan?: Plan } | null>(null)
  const [repeating, setRepeating] = useState<Plan | null>(null)
  const [past, setPast] = useState(false)

  if (!plans) return <p className="muted center">Загрузка…</p>

  const upcoming = plans.filter((p) => p.date >= today())
  const old = plans.filter((p) => p.date < today()).reverse()
  let free = today()
  while (plans.some((p) => p.date === free)) free = addDays(free, 1)

  async function remove(p: Plan) {
    if (!(await confirmAsk(`Отменить тренировку? ${fmtDay(p.date)}`))) return
    await db.deletePlan(p.id)
    haptic('success')
    reload()
  }

  const card = (p: Plan) => (
    <section key={p.id} className="card">
      <div className="cat-title">
        <h2>{fmtDay(p.date)}</h2>
        {p.date === today() && <span className="tag">сегодня</span>}
      </div>
      <FeedbackLine plan={p} exercises={workouts.find((w) => w.date === p.date)?.exercises ?? []} feedback={feedbackOf(p.date)} />
      <PlanItems plan={p} />
      <div className="actions" style={{ marginTop: 10 }}>
        {p.date >= today() && (
          <button className="btn small" onClick={() => setEditing({ plan: p })}>
            Изменить
          </button>
        )}
        <button className="btn small" onClick={() => setRepeating(p)}>
          Повторить
        </button>
        <button className="btn small danger" onClick={() => remove(p)}>
          Убрать
        </button>
      </div>
    </section>
  )

  return (
    <>
      <button className="btn primary block" style={{ marginBottom: 12 }} onClick={() => setEditing({})}>
        <IconPlus /> Назначить тренировку
      </button>
      {!upcoming.length && (
        <p className="muted small center">Впереди ничего не назначено. Ученик увидит тренировку сразу, как вы её сохраните.</p>
      )}
      {upcoming.map(card)}
      {old.length > 0 && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setPast((v) => !v)}>
          {past ? 'Скрыть прошедшие' : `Прошедшие · ${old.length}`}
        </button>
      )}
      {past && old.map(card)}

      {editing && (
        <PlanEditor
          clientId={clientId}
          plan={editing.plan}
          initialDate={free}
          plans={plans}
          workouts={workouts}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      {repeating && (
        <PlanRepeat
          plan={repeating}
          plans={plans}
          onClose={() => setRepeating(null)}
          onSaved={() => {
            setRepeating(null)
            reload()
          }}
        />
      )}
    </>
  )
}
