// Кабинет ученика: выполнение программы, свой вес, замеры и фото и библиотека техники
import { useEffect, useState } from 'react'
import { useCloud } from '../cloud'
import { addDays, db, today } from '../db'
import { IconChevron, IconDumbbell, IconUser } from '../icons'
import { fmtDay, useFeedback, usePlans } from '../plans'
import type { Client, Plan, WeightEntry, Workout, WorkoutExercise } from '../types'
import { doneExercises, fmtSets } from '../workoutStats'
import ClientStats from './ClientStats'
import ExerciseProgress from './ExerciseProgress'
import Exercises from './Exercises'
import MeasureSection from './MeasureSection'
import NotifyCard from './NotifyCard'
import PhotoSection from './PhotoSection'
import PlanItems from './PlanItems'
import StudentDay from './StudentDay'
import { TechniqueButton } from './TechniqueCard'
import WeightSection from './WeightSection'
import { catName, fmtShort, useWorkouts } from './workoutParts'

/** Сегодняшняя тренировка и то, что назначено дальше */
function StudentPlan({
  clientId,
  plans,
  exercisesOf,
  onChange,
}: {
  clientId: string
  plans: Plan[]
  exercisesOf: (date: string) => WorkoutExercise[]
  onChange: (date: string, exs: WorkoutExercise[]) => void
}) {
  const { feedbackOf, reload } = useFeedback(clientId)
  const [open, setOpen] = useState(false)
  const [late, setLate] = useState(false)
  const now = today()
  const yesterday = addDays(now, -1)
  const planOf = (d: string) => plans.find((p) => p.date === d)
  const next = plans.filter((p) => p.date > now)
  // Вчера назначали, но ученик не завершил — можно дозаполнить
  const missed = !!planOf(yesterday) && !feedbackOf(yesterday)

  const day = (date: string, title: string) => (
    <StudentDay
      key={date + (feedbackOf(date) ? '+' : '')}
      clientId={clientId}
      date={date}
      title={title}
      plan={planOf(date)}
      saved={exercisesOf(date)}
      feedback={feedbackOf(date)}
      onChange={(exs) => onChange(date, exs)}
      onFeedback={reload}
    />
  )

  return (
    <>
      {missed && !late && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setLate(true)}>
          Вчерашняя тренировка не завершена · Заполнить
        </button>
      )}
      {late && day(yesterday, 'Вчерашняя тренировка')}
      {planOf(now) || exercisesOf(now).length ? (
        day(now, 'Тренировка на сегодня')
      ) : (
        <div className="card center">
          <b>На сегодня тренировка не назначена</b>
          <div className="muted small">
            {next.length ? `Следующая: ${fmtDay(next[0].date).toLowerCase()}` : 'Она появится здесь, когда тренер её назначит'}
          </div>
        </div>
      )}
      {next.length > 0 && (
        <button className="btn block" style={{ marginBottom: 12 }} onClick={() => setOpen((v) => !v)}>
          {open ? 'Скрыть следующие' : `Следующие тренировки · ${next.length}`}
        </button>
      )}
      {open &&
        next.map((p) => (
          <section key={p.id} className="card">
            <h2>{fmtDay(p.date)}</h2>
            <PlanItems plan={p} />
          </section>
        ))}
    </>
  )
}

function StudentWorkouts({ workouts }: { workouts: Workout[] }) {
  const [progress, setProgress] = useState<string | null>(null)
  const [shown, setShown] = useState(5)
  const history = doneExercises(workouts)
  // Сегодняшняя тренировка показана выше, здесь — прошедшие
  const recent = workouts.filter((w) => w.date < today()).reverse()

  if (!recent.length && !history.length) return <p className="muted center small">Выполненных тренировок пока нет.</p>

  return (
    <>
      {recent.length > 0 && (
        <div className="section-head">
          <h2>Выполненные</h2>
          <span className="muted small">{recent.length}</span>
        </div>
      )}
      {recent.slice(0, shown).map((w) => (
        <section key={w.id} className="card">
          <h2>{fmtDay(w.date)}</h2>
          <ul className="ex-list st-workout">
            {w.exercises.map((e) => (
              <li key={e.id}>
                <div className="grow" onClick={() => setProgress(e.name)}>
                  <div>{e.name}</div>
                  <div className="muted small">{fmtSets(e.sets) || 'без записи подходов'}</div>
                </div>
                <TechniqueButton name={e.name} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {recent.length > shown && (
        <button className="btn block" onClick={() => setShown((n) => n + 10)}>
          Показать ещё
        </button>
      )}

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
      {progress && <ExerciseProgress name={progress} workouts={workouts} onClose={() => setProgress(null)} />}
    </>
  )
}

type Tab = 'workouts' | 'weight' | 'measures' | 'photos'

function StudentHome() {
  const cloud = useCloud()
  const [client, setClient] = useState<Client | null>(null)
  const [weights, setWeights] = useState<WeightEntry[]>([])
  const [tab, setTab] = useState<Tab>('workouts')
  const ids = client ? [client.id] : []
  const { byClient } = usePlans(ids)
  const { byClient: workoutsBy, commit, exercisesOf } = useWorkouts(ids)

  useEffect(() => {
    ;(async () => {
      const c = (await db.listClients())[0]
      if (!c) return
      const w = await db.listWeights(c.id)
      setClient(c)
      setWeights(w)
    })()
  }, [cloud.version])

  const reloadWeights = () => void (client && db.listWeights(client.id).then(setWeights))

  if (!client) return <p className="muted center">{cloud.error || 'Загрузка…'}</p>

  return (
    <>
      <header className="profile">
        <div className="avatar big">{(client.firstName[0] ?? '') + (client.lastName[0] ?? '')}</div>
        <h1>Привет, {client.firstName}</h1>
        {client.goal && <div className="muted">{client.goal}</div>}
        {cloud.error && !cloud.busy && <div className="export-msg error">{cloud.error}. Показаны последние данные.</div>}
      </header>
      <ClientStats client={client} weights={weights} />
      <div className="segmented">
        {(
          [
            ['workouts', 'Тренировки'],
            ['weight', 'Вес'],
            ['measures', 'Замеры'],
            ['photos', 'Фото'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'workouts' && (
        <>
          <StudentPlan
            clientId={client.id}
            plans={byClient[client.id] ?? []}
            exercisesOf={(d) => exercisesOf(client.id, d)}
            onChange={(d, exs) => commit(client.id, d, exs)}
          />
          <NotifyCard student />
          <StudentWorkouts workouts={workoutsBy[client.id] ?? []} />
        </>
      )}
      {tab === 'weight' && <WeightSection clientId={client.id} weights={weights} onChange={reloadWeights} student />}
      {tab === 'measures' && <MeasureSection clientId={client.id} student />}
      {tab === 'photos' && <PhotoSection clientId={client.id} student />}
    </>
  )
}

export default function StudentApp() {
  const [page, setPage] = useState<'home' | 'exercises'>('home')
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [page])
  return (
    <div className="app">
      <main className="screen">{page === 'home' ? <StudentHome /> : <Exercises readOnly />}</main>
      <nav className="tabbar">
        <button className={page === 'home' ? 'active' : ''} onClick={() => setPage('home')}>
          <IconUser /> Мой прогресс
        </button>
        <button className={page === 'exercises' ? 'active' : ''} onClick={() => setPage('exercises')}>
          <IconDumbbell /> Упражнения
        </button>
      </nav>
    </div>
  )
}
