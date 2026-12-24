// Доступ ученика к приложению: пригласить, посмотреть, кто подключён, закрыть
import { useEffect, useState } from 'react'
import type { Nav } from '../App'
import { cloudAvailable, createInvite, getAccess, revokeAccess, syncNow, useCloud, type Access } from '../cloud'
import { confirmAsk, haptic, tg } from '../telegram'
import type { Client } from '../types'

const fmt = (ms: number) => new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

export default function AccessCard({ client, nav }: { client: Client; nav: Nav }) {
  const { on } = useCloud()
  const [access, setAccess] = useState<Access | null>(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const reload = () =>
    getAccess(client.id).then(setAccess, (e: Error) => setMsg({ ok: false, text: e.message }))

  useEffect(() => {
    if (!on) return
    reload()
    // Вернулись в приложение — возможно, ученик уже открыл ссылку
    const f = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [on, client.id])

  if (!cloudAvailable()) return null

  async function run(f: () => Promise<void>) {
    setBusy(true)
    setMsg(null)
    try {
      await f()
      haptic('success')
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
      haptic('error')
    } finally {
      setBusy(false)
    }
  }

  const invite = () =>
    run(async () => {
      await syncNow() // карточка ученика должна быть в облаке
      setLink((await createInvite(client.id)).link)
      await reload()
    })

  async function close() {
    const who = access?.member ? 'Ученик больше не сможет открыть приложение.' : 'Ссылка перестанет работать.'
    if (!(await confirmAsk(`Закрыть доступ? ${who}`))) return
    await run(async () => {
      await revokeAccess(client.id)
      setLink('')
      await reload()
    })
  }

  function share() {
    const text = `${client.firstName}, это ваш личный вход в Coach Progress: тренировки, вес и прогресс. Ссылка только для вас.`
    const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`
    if (tg?.openTelegramLink) tg.openTelegramLink(url)
    else window.open(url, '_blank')
  }

  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setMsg({ ok: true, text: 'Ссылка скопирована' }),
      () => setMsg({ ok: false, text: 'Не удалось скопировать. Нажмите «Отправить».' }),
    )

  const m = access?.member
  return (
    <div className="card">
      <div className="cat-title">
        <h2>Доступ ученика</h2>
        {m && <span className="tag">подключён</span>}
      </div>

      {!on && (
        <>
          <p className="muted small backup-text">Чтобы ученик видел свой прогресс у себя в телефоне, подключите облако.</p>
          <button className="btn block" onClick={() => nav.tab({ name: 'backup' })}>
            К подключению облака
          </button>
        </>
      )}

      {on && m && (
        <>
          <p className="backup-text">
            {m.name}
            {m.username && <span className="muted"> · @{m.username}</span>}
            <span className="muted small" style={{ display: 'block' }}>
              С {fmt(m.since)}. Видит тренировки, вес, замеры и фото. Ваши заметки не видит.
            </span>
          </p>
          <button className="btn danger block" disabled={busy} onClick={close}>
            Закрыть доступ
          </button>
        </>
      )}

      {on && !m && link && (
        <>
          <p className="muted small backup-text">
            Ссылка действует 7 дней и срабатывает один раз: вход получит первый, кто её откроет. Отправьте её лично ученику.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={share}>
              Отправить
            </button>
            <button className="btn" onClick={copy}>
              Скопировать
            </button>
          </div>
        </>
      )}

      {on && !m && !link && (access || msg) && (
        <>
          <p className="muted small backup-text">
            {access?.invite
              ? `Приглашение создано и действует до ${fmt(access.invite.expiresAt)}. Новая ссылка отменит прежнюю.`
              : 'Ученик увидит только свою карточку: тренировки, вес, замеры и фото. Изменить ничего не сможет, ваших заметок не увидит.'}
          </p>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={invite}>
              {busy ? 'Создаю ссылку…' : access?.invite ? 'Новая ссылка' : 'Пригласить'}
            </button>
            {access?.invite && (
              <button className="btn danger" disabled={busy} onClick={close}>
                Отменить
              </button>
            )}
          </div>
        </>
      )}
      {on && !access && !msg && <p className="muted small">Проверяю доступ…</p>}
      {msg && <div className={msg.ok ? 'export-msg' : 'export-msg error'}>{msg.text}</div>}
    </div>
  )
}
