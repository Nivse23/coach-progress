// Вход: приложение работает только внутри Telegram и само понимает, кто его открыл.
// Тренер — ID из списка ALLOWED_IDS (переменная в настройках GitHub).
// Ученик — тот, кого тренер пригласил личной ссылкой: это проверяет сервер (worker/src/cloud.js).
// Этот экран только показывает нужный кабинет; данные защищает сервер.
import { useEffect, useState, type ReactNode } from 'react'
import { cloudAvailable, CloudError, openSession, resumeCloud, startCloud, stopCloud } from './cloud'
import { getMeta, openStudentDb, setMeta, wipeAll } from './db'
import StudentApp from './screens/StudentApp'
import { insideTelegram, startParam, tg } from './telegram'

const ALLOWED = (import.meta.env.VITE_ALLOWED_IDS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

function Lock({ title, text, id, onRetry }: { title: string; text: string; id?: number; onRetry?: () => void }) {
  return (
    <div className="gate">
      <div className="gate-ic">🔒</div>
      <div className="eyebrow">Coach Progress</div>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      {onRetry && (
        <button className="btn primary" onClick={onRetry}>
          Попробовать ещё раз
        </button>
      )}
      {id !== undefined && (
        <p className="gate-id">
          Ваш Telegram ID: <b className="num">{id}</b>
        </p>
      )}
    </div>
  )
}

function TrainerGate({ children }: { children: ReactNode }) {
  useEffect(() => void resumeCloud(), [])
  return <>{children}</>
}

type StudentState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'denied'; text: string } | { kind: 'offline'; text: string }

function StudentGate({ id }: { id: number }) {
  const [state, setState] = useState<StudentState>({ kind: 'loading' })

  async function enter() {
    setState({ kind: 'loading' })
    // Доступ закрыли — стираем данные ученика и с этого телефона
    const deny = async (e: CloudError) => {
      stopCloud()
      await wipeAll()
      setState({ kind: 'denied', text: e.message })
    }
    try {
      const s = await openSession(startParam())
      if (s.role !== 'student') throw new Error('Этот ID не добавлен в настройки публикации (ALLOWED_IDS)')
      const card = `${s.coachId}/${s.clientId}`
      if ((await getMeta('card')) !== card) {
        await wipeAll()
        await setMeta('card', card)
      }
    } catch (e) {
      if (e instanceof CloudError && e.status === 403) return deny(e)
      // Нет связи, но ученик уже входил — показываем сохранённое
      if (!(await getMeta('card'))) return setState({ kind: 'offline', text: (e as Error).message })
    }
    setState({ kind: 'ready' })
    void startCloud(deny)
  }

  useEffect(() => void enter(), [])

  if (state.kind === 'loading') return <div className="gate muted">Загрузка…</div>
  if (state.kind === 'offline') return <Lock title="Не получилось войти" text={state.text} onRetry={enter} />
  if (state.kind === 'denied') return <Lock title="Нет доступа" text={state.text} id={id} />
  return <StudentApp />
}

export default function Gate({ children }: { children: ReactNode }) {
  // При разработке на компьютере, вне Telegram, проверку не включаем
  if (import.meta.env.DEV && !insideTelegram) return <>{children}</>
  if (!insideTelegram) return <Lock title="Только через Telegram" text="Откройте приложение кнопкой в чате с ботом." />

  const id = tg!.initDataUnsafe!.user!.id
  if (!ALLOWED.length)
    return <Lock title="Доступ не настроен" text="Добавьте этот ID в настройки публикации (ALLOWED_IDS)." id={id} />
  if (ALLOWED.includes(String(id))) return <TrainerGate>{children}</TrainerGate>
  if (!cloudAvailable()) return <Lock title="Нет доступа" text="Это приложение личное." id={id} />

  openStudentDb(id)
  return <StudentGate id={id} />
}
