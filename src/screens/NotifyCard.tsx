// Сообщения от бота: ученику — напоминание о тренировке, тренеру — что ученик её завершил
import { useEffect, useState } from 'react'
import { notifySettings, useCloud, type NotifySettings } from '../cloud'
import { IconBell } from '../icons'
import { askWriteAccess, haptic } from '../telegram'

const HOURS = Array.from({ length: 15 }, (_, i) => i + 6)

export default function NotifyCard({ student }: { student?: boolean }) {
  const { on } = useCloud()
  const [s, setS] = useState<NotifySettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (on) notifySettings({}).then(setS, () => {}) // нет связи — просто не показываем
  }, [on])

  if (!on || !s) return null

  async function change(patch: Partial<NotifySettings>) {
    setBusy(true)
    setError('')
    try {
      if (patch.enabled && !(await askWriteAccess())) throw new Error('Без разрешения бот не сможет вам написать')
      setS(await notifySettings(patch))
      haptic('success')
    } catch (e) {
      setError((e as Error).message)
      haptic('error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <div className="backup-head">
        <div className="feed-ic">
          <IconBell />
        </div>
        <div className="grow">
          <div className="title">{student ? 'Напоминания о тренировках' : 'Уведомления от бота'}</div>
          <div className="muted small">{s.enabled ? 'Включены' : 'Выключены'}</div>
        </div>
      </div>
      <p className="muted small backup-text">
        {student
          ? 'Бот напишет вам в Telegram в день, на который назначена тренировка.'
          : 'Бот напишет вам, когда ученик завершит тренировку: сколько сделано, оценка и комментарий.'}
      </p>
      {student && s.enabled && (
        <label className="notify-hour">
          Напоминать в
          <select className="field" value={s.hour} disabled={busy} onChange={(e) => change({ hour: +e.target.value })}>
            {HOURS.map((h) => (
              <option key={h} value={h}>
                {h}:00
              </option>
            ))}
          </select>
        </label>
      )}
      <button className={s.enabled ? 'btn block' : 'btn primary block'} disabled={busy} onClick={() => change({ enabled: !s.enabled })}>
        {s.enabled ? 'Выключить' : 'Включить'}
      </button>
      {error && <div className="export-msg error">{error}</div>}
    </div>
  )
}
