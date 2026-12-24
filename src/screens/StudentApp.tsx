// Кабинет ученика: свой прогресс (только просмотр) и библиотека техники
import { useEffect, useState } from 'react'
import { useCloud } from '../cloud'
import { db } from '../db'
import { IconChevron, IconDumbbell, IconUser } from '../icons'
import type { Client, WeightEntry, Workout } from '../types'
import { doneExercises, fmtSets } from '../workoutStats'
import ClientStats from './ClientStats'
import ExerciseProgress from './ExerciseProgress'
import Exercises from './Exercises'
import MeasureSection from './MeasureSection'
import PhotoSection from './PhotoSection'
import { TechniqueButton } from './TechniqueCard'
import WeightSection from './WeightSection'
import { catName, fmtShort } from './workoutParts'

const fmtDay = (d: string) => {
  const s = new Date(d + 'T00:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
  return s[0].toUpperCase() + s.slice(1)
}

function StudentWorkouts({ workouts }: { workouts: Workout[] }) {
  const [progress, setProgress] = useState<string | null>(null)
  const [shown, setShown] = useState(5)
  const history = doneExercises(workouts)
  const recent = [...workouts].reverse()

  if (!workouts.length) return <p className="muted center small">Тренировок пока нет. Они появятся, когда тренер их запишет.</p>

  return (
    <>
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
      {tab === 'workouts' && <StudentWorkouts workouts={workouts} />}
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
