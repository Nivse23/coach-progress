// Кабинет ученика: программа и свой прогресс (только просмотр) и библиотека техники
import { useEffect, useState } from 'react'
import { useCloud } from '../cloud'
import { db, today } from '../db'
import { IconChevron, IconDumbbell, IconUser } from '../icons'
import { fmtDay, usePlans } from '../plans'
import type { Client, Plan, WeightEntry, Workout } from '../types'
import { doneExercises, fmtSets } from '../workoutStats'
import ClientStats from './ClientStats'
import ExerciseProgress from './ExerciseProgress'
import Exercises from './Exercises'
import MeasureSection from './MeasureSection'
import PhotoSection from './PhotoSection'
import PlanItems from './PlanItems'
import { TechniqueButton } from './TechniqueCard'
import WeightSection from './WeightSection'
import { catName, fmtShort } from './workoutParts'

/** Что назначено: сегодня и дальше */
function StudentPlan({ plans }: { plans: Plan[] }) {
  const [open, setOpen] = useState(false)
  const now = plans.find((p) => p.date === today())
  const next = plans.filter((p) => p.date > today())
  return (
    <>
      {now ? (
        <section className="card plan-today">
          <div className="eyebrow accent">Тренировка на сегодня</div>
          <h2>{fmtDay(now.date)}</h2>
          <PlanItems plan={now} />
        </section>
      ) : (
        <div className="card center">
          <b>На сегодня тренировка не назначена</b>
          <div className="muted small">{next.length ? `Следующая: ${fmtDay(next[0].date).toLowerCase()}` : 'Она появится здесь, когда тренер её назначит'}</div>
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
  // Сегодняшнюю заготовку без единого подхода ещё не считаем выполненной
  const recent = workouts.filter((w) => w.date < today() || w.exercises.some((e) => fmtSets(e.sets))).reverse()

  if (!recent.length) return <p className="muted center small">Выполненных тренировок пока нет.</p>

  return (
    <>
      <div className="section-head">
        <h2>Выполненные</h2>
        <span className="muted small">{recent.length}</span>
      </div>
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
  const [workouts, setWorkouts] = useState<Workout[]>([])
  const [tab, setTab] = useState<Tab>('workouts')
  const { byClient } = usePlans(client ? [client.id] : [])

  useEffect(() => {
    ;(async () => {
      const c = (await db.listClients())[0]
      if (!c) return
      const [w, t] = await Promise.all([db.listWeights(c.id), db.listWorkouts(c.id)])
      setClient(c)
      setWeights(w)
      setWorkouts(t)
    })()
  }, [cloud.version])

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
          <StudentPlan plans={byClient[client.id] ?? []} />
          <StudentWorkouts workouts={workouts} />
        </>
      )}
      {tab === 'weight' && <WeightSection clientId={client.id} weights={weights} onChange={() => {}} readOnly />}
      {tab === 'measures' && <MeasureSection clientId={client.id} readOnly />}
      {tab === 'photos' && <PhotoSection clientId={client.id} readOnly />}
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
