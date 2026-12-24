// Облако: синхронизация записей с сервером (worker/src/cloud.js).
// Рабочая копия всегда на телефоне — приложение работает и без интернета,
// а изменения уходят в облако, как только связь появится.
import { useSyncExternalStore } from 'react'
import {
  applyPulled,
  enqueueAll,
  getMeta,
  onLocalChange,
  outboxBatch,
  outboxDone,
  photoLoaded,
  photosToLoad,
  setMeta,
  type PulledRecord,
} from './db'
import { insideTelegram, tg } from './telegram'

const API = import.meta.env.VITE_FILE_RELAY_URL?.replace(/\/+$/, '')

/** Облако доступно только внутри Telegram: вход — по его подписи */
export const cloudAvailable = () => !!API && insideTelegram && !!tg?.initData

export class CloudError extends Error {
  constructor(
    message: string,
    /** 0 — нет связи */
    readonly status: number,
    readonly code = '',
  ) {
    super(message)
  }
}

async function request(path: string, init: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(API + path, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `tma ${tg!.initData}` },
    })
  } catch {
    throw new CloudError('Нет связи с облаком', 0)
  }
  if (res.ok) return res
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string }
  throw new CloudError(body.error || `Ошибка облака ${res.status}`, res.status, body.code)
}

const post = async <T>(path: string, body: unknown): Promise<T> =>
  (await request(path, { method: 'POST', body: JSON.stringify(body) })).json()

// --- Вход и доступ ---

export type Session = { role: 'trainer'; coachId: number } | { role: 'student'; coachId: number; clientId: string }
export interface Access {
  member: { name: string; username: string | null; since: number } | null
  invite: { expiresAt: number } | null
}

export const openSession = (invite?: string) => post<Session>('/api/session', { invite })
export const getAccess = (clientId: string) => post<Access>('/api/access', { clientId })
export const createInvite = (clientId: string) => post<{ link: string; expiresAt: number }>('/api/invite', { clientId })
export const revokeAccess = (clientId: string) => post('/api/revoke', { clientId })

export interface NotifySettings {
  enabled: boolean
  hour: number
}
/** Сообщения от бота: пустой patch — прочитать. Часовой пояс телефона нужен, чтобы напомнить вовремя */
export const notifySettings = (patch: Partial<NotifySettings>) =>
  post<NotifySettings>('/api/notify', { ...patch, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })

// --- Состояние для экранов ---

export interface CloudState {
  on: boolean
  busy: boolean
  error: string
  lastSync: number
  /** Растёт, когда из облака пришли изменения: экраны перечитывают данные */
  version: number
}
let state: CloudState = { on: false, busy: false, error: '', lastSync: 0, version: 0 }
const listeners = new Set<() => void>()
const set = (patch: Partial<CloudState>) => {
  state = { ...state, ...patch }
  listeners.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
export const useCloud = () => useSyncExternalStore(subscribe, () => state)
export const useCloudVersion = () => useSyncExternalStore(subscribe, () => state.version)

// --- Синхронизация ---

const MAX_BATCH_CHARS = 300_000 // небольшие порции: сервер бесплатный, время на запрос ограничено
let onDenied: (e: CloudError) => void = () => {}

async function pushAndPull() {
  let since = (await getMeta<number>('cursor')) ?? 0
  for (;;) {
    const { items, more: moreLocal } = await outboxBatch(100, MAX_BATCH_CHARS)
    // Сначала сам снимок, потом запись о нём — чтобы у ученика не появилась пустая карточка фото
    for (const it of items) {
      if (it.blob) {
        await request(`/api/photo/${it.id}`, {
          method: 'PUT',
          body: it.blob,
          headers: { 'Content-Type': it.blob.type || 'image/jpeg' },
        })
      }
    }
    const res = await post<{ cursor: number; more: boolean; records: PulledRecord[] }>('/api/sync', {
      since,
      changes: items.map(({ store, id, at, data }) => ({ store, id, at, ...(data ? { data } : { deleted: true }) })),
    })
    await outboxDone(items)
    const changed = await applyPulled(res.records, res.cursor)
    since = res.cursor
    if (changed) set({ version: state.version + 1 })
    if (!moreLocal && !res.more) break
  }
}

async function loadPhotos() {
  let loaded = 0
  const bump = () => set({ version: state.version + 1 })
  try {
    for (const id of await photosToLoad()) {
      try {
        const blob = await (await request(`/api/photo/${id}`, { method: 'GET' })).blob()
        await photoLoaded(id, blob)
        if (++loaded % 10 === 0) bump()
      } catch (e) {
        // Снимок ещё не разошёлся по серверам — попробуем в следующий раз
        if (!(e instanceof CloudError && e.status === 404)) throw e
      }
    }
  } finally {
    if (loaded % 10) bump()
  }
}

let running: Promise<void> | null = null
let again = false

/** Отправить свои изменения и забрать чужие. Одновременно идёт только одна синхронизация. */
export function syncNow(): Promise<void> {
  if (!state.on || !cloudAvailable()) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    set({ busy: true })
    try {
      do {
        again = false
        await pushAndPull()
        await loadPhotos()
      } while (again)
      set({ error: '', lastSync: Date.now() })
    } catch (e) {
      set({ error: (e as Error).message })
      if (e instanceof CloudError && e.code === 'no_access') onDenied(e)
    } finally {
      running = null
      set({ busy: false })
    }
  })()
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
let started = false

/** Включает фоновую синхронизацию: после правок, при возврате в приложение и раз в минуту */
export function startCloud(denied: (e: CloudError) => void = () => {}) {
  onDenied = denied
  set({ on: true })
  if (!started) {
    started = true
    onLocalChange(() => {
      clearTimeout(timer)
      timer = setTimeout(syncNow, 1500)
    })
    document.addEventListener('visibilitychange', () => void syncNow())
    window.addEventListener('online', () => void syncNow())
    setInterval(() => document.visibilityState === 'visible' && syncNow(), 60_000)
  }
  return syncNow()
}

export const stopCloud = () => set({ on: false })

/** При запуске у тренера: включаем, если облако уже подключали на этом телефоне */
export async function resumeCloud() {
  if (cloudAvailable() && (await getMeta<boolean>('cloudOn'))) void startCloud()
}

/** Первое подключение на этом телефоне: всё, что здесь есть, ставим в очередь на отправку */
export async function connectCloud() {
  const s = await openSession()
  if (s.role !== 'trainer') throw new Error('Облако подключает только тренер')
  await enqueueAll()
  await setMeta('cloudOn', true)
  await startCloud()
}
