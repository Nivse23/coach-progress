// Дневник тренировок одного ученика: дата → упражнения → подходы (вес × повторы)
import { useState } from 'react'
import { newId, today } from '../db'
import { IconChevron, IconClose, IconPlus, IconUsers } from '../icons'
import { confirmAsk, haptic } from '../telegram'
import type { WorkoutExercise } from '../types'
import { countDone, doneExercises, fmtSets } from '../workoutStats'
import { fmtTarget, useFeedback, usePlans } from '../plans'
import ExercisePicker from './ExercisePicker'
import ExerciseProgress from './ExerciseProgress'
import FeedbackLine from './FeedbackLine'
import PlanSection from './PlanSection'
import { TechniqueButton } from './TechniqueCard'
import { catName, DateBar, emptySet, fmtShort, newSets, prevOf, SetsEditor, useWorkouts } from './workoutParts'

export default function WorkoutSection({
  clientId,
  onGroup,
}: {
  clientId: string
  /** Открыть совместную тренировку с этим учеником на выбранную дату */
  onGroup?: (date: string) => void
}) {
  const { byClient, commit: commitFor, exercisesOf } = useWorkouts([clientId])
  const all = byClient[clientId] ?? []
  const [date, setDate] = useState(today())
  const [picker, setPicker] = useState(false)
  const [view, setView] = useState<'diary' | 'plan'>('diary')
  const { byClient: plansBy, planOf, reload: reloadPlans } = usePlans([clientId])
  const plan = planOf(clientId, date)
  const { feedbackOf } = useFeedback(clientId)
  const feedback = feedbackOf(date)
  const [progress, setProgress] = useState<string | null>(null)

  const exercises = exercisesOf(clientId, date)
  const lastWorkout = all.filter((w) => w.date < date).at(-1)
  const commit = (exs: WorkoutExercise[]) => commitFor(clientId, date, exs)
  const updateEx = (id: string, patch: Partial<WorkoutExercise>) =>
    commit(exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)))

  function addExercise(name: string, category: string) {
    commit([...exercises, { id: newId(), name, category, sets: newSets(prevOf(all, date, name)) }])
  }

  function repeatLast() {
    if (!lastWorkout) return
    haptic('success')
    commit(lastWorkout.exercises.map((e) => ({ ...e, id: newId(), sets: e.sets.map(emptySet) })))
  }

  // Переносим назначенные упражнения в дневник: подходы пустые, цель видна рядом
  function fillFromPlan() {
    if (!plan) return
    haptic('success')
    const have = new Set(exercises.map((e) => e.name))
    commit([
      ...exercises,
      ...plan.items
        .filter((i) => !have.has(i.name))
        .map((i) => ({ id: i.id, name: i.name, category: i.category, sets: Array.from({ length: +i.sets || 1 }, emptySet) })),
    ])
  }
  const target = (name: string) => plan?.items.find((i) => i.name === name)
  const missing = plan?.items.filter((i) => !exercises.some((e) => e.name === i.name)).length ?? 0

  async function removeEx(e: WorkoutExercise) {
    if (fmtSets(e.sets) && !(await confirmAsk(`Убрать «${e.name}» из тренировки?`))) return
    commit(exercises.filter((x) => x.id !== e.id))
  }

  const totalSets = countDone(exercises).done
  const history = doneExercises(all)
  const recentDates = [...all].reverse().slice(0, 12)

  if (progress) return <ExerciseProgress name={progress} workouts={all} onClose={() => setProgress(null)} />

  const switcher = (
    <div className="segmented">
      <button className={view === 'diary' ? 'active' : ''} onClick={() => setView('diary')}>
        Дневник
      </button>
      <button className={view === 'plan' ? 'active' : ''} onClick={() => setView('plan')}>
        Программа
      </button>
    </div>
  )
  if (view === 'plan')
    return (
      <>
        {switcher}
        <PlanSection clientId={clientId} plans={plansBy[clientId]} reload={reloadPlans} workouts={all} feedbackOf={feedbackOf} />
      </>
    )

  return (
    <>
      {switcher}
      <DateBar date={date} setDate={setDate} />

      {recentDates.length > 0 && (
        <div className="chips">
          {date !== today() && (
            <button className="chip" onClick={() => setDate(today())}>
              Сегодня
            </button>
          )}
          {recentDates.map((w) => (
            <button key={w.id} className={w.date === date ? 'chip active' : 'chip'} onClick={() => setDate(w.date)}>
              {fmtShort(w.date)}
            </button>
          ))}
        </div>
      )}

      {feedback && (
        <div className="card">
          <FeedbackLine plan={plan} exercises={exercises} feedback={feedback} />
        </div>
      )}

      {exercises.length === 0 && (
        <div className="card center">
          <p className="muted" style={{ marginTop: 0 }}>
            {plan ? `По программе назначено упражнений: ${plan.items.length}` : 'На этот день тренировки нет'}
          </p>
          <div className="form">
            {plan && (
              <button className="btn primary block" onClick={fillFromPlan}>
                Заполнить по программе
              </button>
            )}
            <button className={plan ? 'btn block' : 'btn primary block'} onClick={() => setPicker(true)}>
              <IconPlus /> Добавить упражнение
            </button>
            {lastWorkout && (
              <button className="btn block" onClick={repeatLast}>
                Повторить тренировку от {fmtShort(lastWorkout.date)}
              </button>
            )}
          </div>
        </div>
      )}

      {onGroup && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => onGroup(date)}>
          <IconUsers /> Тренируется вместе с другим учеником
        </button>
      )}

      {exercises.length > 0 && (
        <div className="section-head" style={{ marginTop: 4 }}>
          <h2>Тренировка</h2>
          <span className="muted small">
            {exercises.length} упр. · {totalSets} подх.
          </span>
        </div>
      )}

      {exercises.map((e) => {
        const prev = prevOf(all, date, e.name)
        return (
          <div key={e.id} className="card ex-card">
            <div className="ex-head">
              <div className="grow" onClick={() => setProgress(e.name)} style={{ cursor: 'pointer' }}>
                <div className="eyebrow">{catName(e.category)}</div>
                <div className="ex-name">{e.name}</div>
                {target(e.name) && <div className="plan-target">План: {fmtTarget(target(e.name)!)}</div>}
                {prev && <div className="muted small">Прошлый раз: {fmtSets(prev.sets)}</div>}
              </div>
              <button className="icon" onClick={() => removeEx(e)} aria-label="Убрать упражнение">
                <IconClose />
              </button>
            </div>
            <div className="ex-tools">
              <TechniqueButton name={e.name} />
              <button className="btn small" onClick={() => setProgress(e.name)}>
                График
              </button>
            </div>
            <SetsEditor sets={e.sets} prev={prev?.sets} onChange={(sets) => updateEx(e.id, { sets })} />
          </div>
        )
      })}

      {exercises.length > 0 && missing > 0 && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={fillFromPlan}>
          Добавить остальное из программы · {missing}
        </button>
      )}

      {exercises.length > 0 && (
        <button className="btn primary block" onClick={() => setPicker(true)}>
          <IconPlus /> Добавить упражнение
        </button>
      )}

      {/* Прогресс по всем упражнениям ученика */}
      {history.length > 0 && (
        <>
          <div className="section-head">
            <h2>Прогресс по упражнениям</h2>
            <span className="muted small">{history.length}</span>
          </div>
          <ul className="list">
            {history.map((h) => (
              <li key={h.name} className="list-item" onClick={() => setProgress(h.name)}>
                <div className="grow">
                  <div className="title">{h.name}</div>
                  <div className="muted small">
                    {catName(h.category)} · {h.count} трен. · последняя {fmtShort(h.last)}
                  </div>
                </div>
                <span className="chev">
                  <IconChevron />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {picker && (
        <ExercisePicker
          added={new Set(exercises.map((e) => e.name))}
          onAdd={addExercise}
          onClose={() => setPicker(false)}
        />
      )}
    </>
  )
}
