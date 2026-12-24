// Слой хранения данных.
// IndexedDB: рабочая копия данных на устройстве, где открыт Telegram.
// Каждая правка попадает ещё и в очередь outbox — оттуда её забирает облако (cloud.ts).
import type { Author, Client, CustomExercise, Feedback, Measurement, Photo, Plan, WeightEntry, Workout } from './types'

let dbName = 'fit-trainer'
const DB_VERSION = 6

/** У ученика своя база: на одном телефоне данные тренера и ученика не смешиваются. Вызывать до первого обращения. */
export function openStudentDb(tgId: number) {
  dbName = `fit-trainer-student-${tgId}`
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION)
    req.onupgradeneeded = (e) => {
      const db = req.result
      // Миграции по версиям: старые данные сохраняются
      if (e.oldVersion < 1) {
        db.createObjectStore('clients', { keyPath: 'id' })
        db.createObjectStore('weights', { keyPath: 'id' }).createIndex('clientId', 'clientId')
        db.createObjectStore('photos', { keyPath: 'id' }).createIndex('clientId', 'clientId')
        db.createObjectStore('exercises', { keyPath: 'id' })
      }
      if (e.oldVersion < 2) {
        db.createObjectStore('measurements', { keyPath: 'id' }).createIndex('clientId', 'clientId')
      }
      if (e.oldVersion < 3) {
        db.createObjectStore('workouts', { keyPath: 'id' }).createIndex('clientId', 'clientId')
      }
      if (e.oldVersion < 4) {
        db.createObjectStore('outbox', { keyPath: 'key' }) // что ещё не отправлено в облако
        db.createObjectStore('photoQueue', { keyPath: 'id' }) // фото, которые ещё не скачаны
        db.createObjectStore('meta') // служебное: включено ли облако, докуда синхронизировано
      }
      if (e.oldVersion < 5) {
        db.createObjectStore('plans', { keyPath: 'id' }).createIndex('clientId', 'clientId')
      }
      if (e.oldVersion < 6) {
        db.createObjectStore('feedback', { keyPath: 'id' }).createIndex('clientId', 'clientId')
      }
      // Прежняя версия могла пропустить из облака записи новых видов — перечитываем его с начала
      req.transaction!.objectStore('meta').delete('cursor')
    }
    req.onsuccess = () => {
      // Не мешаем обновлению базы, если приложение открыто ещё где-то
      req.result.onversionchange = () => {
        req.result.close()
        dbPromise = null
      }
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
  })
  // Просим браузер не удалять данные при нехватке места
  navigator.storage?.persist?.().catch(() => {})
  return dbPromise
}

type StoreName = 'clients' | 'weights' | 'photos' | 'exercises' | 'measurements' | 'workouts' | 'plans' | 'feedback'
type ClientStore = 'weights' | 'photos' | 'measurements' | 'workouts' | 'plans' | 'feedback'

/** Событие в ленте активности ученика */
export interface ActivityEvent {
  clientId: string
  kind: 'weight' | 'measure' | 'photo' | 'workout' | 'feedback'
  date: string
  text: string
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function store(name: StoreName, mode: IDBTransactionMode = 'readonly') {
  const db = await openDb()
  return db.transaction(name, mode).objectStore(name)
}

async function all<T>(name: StoreName): Promise<T[]> {
  return wrap((await store(name)).getAll()) as Promise<T[]>
}
async function byClient<T>(name: ClientStore, clientId: string): Promise<T[]> {
  return wrap((await store(name)).index('clientId').getAll(clientId)) as Promise<T[]>
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('Не удалось сохранить данные'))
  })

let notifyChange = () => {}
/** Вызывается после каждой местной правки */
export const onLocalChange = (f: () => void) => {
  notifyChange = f
}

interface OutboxItem {
  key: string
  store: StoreName
  id: string
  at: number // время правки: в облаке побеждает более поздняя
  tok: string // меняется при каждой правке — чтобы не потерять правку, сделанную во время отправки
}
const queued = (name: StoreName, id: string, at = Date.now()): OutboxItem => ({
  key: `${name}:${id}`,
  store: name,
  id,
  at,
  tok: newId(),
})

// Запись и пометка «отправить в облако» — одной транзакцией
async function put<T extends { id: string }>(name: StoreName, value: T): Promise<T> {
  const tx = (await openDb()).transaction([name, 'outbox'], 'readwrite')
  tx.objectStore(name).put(value)
  tx.objectStore('outbox').put(queued(name, value.id))
  await done(tx)
  notifyChange()
  return value
}
async function del(name: StoreName, id: string) {
  const tx = (await openDb()).transaction([name, 'outbox'], 'readwrite')
  tx.objectStore(name).delete(id)
  tx.objectStore('outbox').put(queued(name, id))
  await done(tx)
  notifyChange()
}

export const ALL_STORES: StoreName[] = ['clients', 'weights', 'photos', 'exercises', 'measurements', 'workouts', 'plans', 'feedback']

/** Все записи всех таблиц — для резервной копии */
export async function dumpAll(): Promise<Record<StoreName, unknown[]>> {
  const out = {} as Record<StoreName, unknown[]>
  for (const name of ALL_STORES) out[name] = await all(name)
  return out
}

/** Записывает данные из копии одной транзакцией: совпадающие записи заменяются, остальные остаются */
export async function restoreAll(data: Partial<Record<StoreName, unknown[]>>) {
  const conn = await openDb()
  const tx = conn.transaction([...ALL_STORES, 'outbox'], 'readwrite')
  for (const name of ALL_STORES)
    for (const v of (data[name] ?? []) as { id: string }[]) {
      tx.objectStore(name).put(v)
      tx.objectStore('outbox').put(queued(name, v.id))
    }
  await done(tx)
  notifyChange()
}

// --- Для облака (cloud.ts) ---

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return wrap((await openDb()).transaction('meta').objectStore('meta').get(key)) as Promise<T | undefined>
}
export async function setMeta(key: string, value: unknown) {
  const tx = (await openDb()).transaction('meta', 'readwrite')
  tx.objectStore('meta').put(value, key)
  await done(tx)
}

/** Стирает всё в текущей базе (ученику закрыли доступ или привязали другую карточку) */
export async function wipeAll() {
  const names = [...ALL_STORES, 'outbox', 'photoQueue', 'meta']
  const tx = (await openDb()).transaction(names, 'readwrite')
  for (const n of names) tx.objectStore(n).clear()
  await done(tx)
}

/** Первое подключение: в очередь идут все записи. Время 1 — если в облаке уже есть запись, главнее она. */
export async function enqueueAll() {
  const tx = (await openDb()).transaction([...ALL_STORES, 'outbox', 'meta'], 'readwrite')
  const out = tx.objectStore('outbox')
  const waiting = new Set((await wrap(out.getAllKeys())) as string[])
  for (const name of ALL_STORES)
    for (const id of (await wrap(tx.objectStore(name).getAllKeys())) as string[])
      if (!waiting.has(`${name}:${id}`)) out.put(queued(name, id, 1))
  tx.objectStore('meta').delete('cursor')
  await done(tx)
}

export interface OutgoingItem extends OutboxItem {
  data?: Record<string, unknown> // нет — запись удалена
  blob?: Blob
}

export async function outboxBatch(limit: number, maxChars: number): Promise<{ items: OutgoingItem[]; more: boolean }> {
  const tx = (await openDb()).transaction([...ALL_STORES, 'outbox'])
  const rows = (await wrap(tx.objectStore('outbox').getAll(null, limit + 1))) as OutboxItem[]
  const items: OutgoingItem[] = []
  let chars = 0
  for (const row of rows.slice(0, limit)) {
    const rec = (await wrap(tx.objectStore(row.store).get(row.id))) as (Record<string, unknown> & { blob?: Blob }) | undefined
    const { blob, ...data } = rec ?? {}
    // Снимок считаем за 30 тысяч знаков: в одной порции не больше десятка фото
    chars += (rec ? JSON.stringify(data).length : 0) + (blob ? 30_000 : 0)
    if (items.length && chars > maxChars) break
    items.push({ ...row, data: rec && data, blob: row.store === 'photos' ? blob : undefined })
  }
  return { items, more: items.length < rows.length }
}

/** Отправлено. Если запись успели изменить ещё раз — она остаётся в очереди. */
export async function outboxDone(items: OutboxItem[]) {
  if (!items.length) return
  const tx = (await openDb()).transaction('outbox', 'readwrite')
  const out = tx.objectStore('outbox')
  for (const it of items) {
    const req = out.get(it.key)
    req.onsuccess = () => {
      if ((req.result as OutboxItem | undefined)?.tok === it.tok) out.delete(it.key)
    }
  }
  await done(tx)
}

export interface PulledRecord {
  store: StoreName
  id: string
  deleted?: boolean
  data?: Record<string, unknown>
}

/** Записывает пришедшее из облака; возвращает, изменилось ли что-нибудь */
export async function applyPulled(records: PulledRecord[], cursor: number): Promise<boolean> {
  const tx = (await openDb()).transaction([...ALL_STORES, 'outbox', 'photoQueue', 'meta'], 'readwrite')
  let changed = false
  for (const r of records) {
    if (!ALL_STORES.includes(r.store)) continue
    // Здесь есть более свежая неотправленная правка — её не трогаем
    if (await wrap(tx.objectStore('outbox').getKey(`${r.store}:${r.id}`))) continue
    const s = tx.objectStore(r.store)
    const old = (await wrap(s.get(r.id))) as Record<string, unknown> | undefined
    if (r.deleted) {
      if (r.store === 'photos') tx.objectStore('photoQueue').delete(r.id)
      if (old) {
        s.delete(r.id)
        changed = true
      }
      continue
    }
    if (r.store === 'photos' && !old) {
      tx.objectStore('photoQueue').put(r.data)
      continue
    }
    const { blob, ...plain } = old ?? {}
    if (old && sameData(plain, r.data!)) continue
    s.put(blob ? { ...r.data, blob } : r.data)
    changed = true
  }
  tx.objectStore('meta').put(cursor, 'cursor')
  await done(tx)
  return changed
}

// Порядок полей может отличаться, поэтому сравниваем по отсортированным ключам верхнего уровня
const sameData = (a: Record<string, unknown>, b: Record<string, unknown>) => {
  const norm = (o: Record<string, unknown>) =>
    JSON.stringify(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, o[k]]))
  return norm(a) === norm(b)
}

export async function photosToLoad(): Promise<string[]> {
  return wrap((await openDb()).transaction('photoQueue').objectStore('photoQueue').getAllKeys()) as Promise<string[]>
}
export async function photoLoaded(id: string, blob: Blob) {
  const tx = (await openDb()).transaction(['photos', 'photoQueue'], 'readwrite')
  const q = tx.objectStore('photoQueue')
  // Пока качали, фото могли удалить — тогда в очереди его уже нет
  const meta = (await wrap(q.get(id))) as Record<string, unknown> | undefined
  if (meta) {
    tx.objectStore('photos').put({ ...meta, blob })
    q.delete(id)
  }
  await done(tx)
}

export const newId = () =>
  (crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2))

/** Сегодняшняя дата в местном часовом поясе (YYYY-MM-DD) */
export const today = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/** Сдвиг даты YYYY-MM-DD на n дней */
export const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T12:00')
  d.setDate(d.getDate() + n)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

/** Сколько дней прошло с даты YYYY-MM-DD */
export const daysSince = (date: string) =>
  Math.round((+new Date(today() + 'T00:00') - +new Date(date + 'T00:00')) / 86400000)

export const ago = (date: string) => {
  const d = daysSince(date)
  if (d <= 0) return 'сегодня'
  if (d === 1) return 'вчера'
  if (d < 7) return `${d} дн. назад`
  if (d < 30) return `${Math.floor(d / 7)} нед. назад`
  return new Date(date + 'T00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

const RATING_TEXT = { bad: '😣 плохо', ok: '😐 нормально', good: '💪 хорошо' }

const from = (by?: Author) => (by ? ' · от ученика' : '')

const byDate = <T extends { date: string }>(a: T, b: T) => a.date.localeCompare(b.date)

export const db = {
  // Ученики
  listClients: async () =>
    (await all<Client>('clients')).sort((a, b) =>
      `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'ru'),
    ),
  getClient: async (id: string) => wrap((await store('clients')).get(id)) as Promise<Client | undefined>,
  saveClient: (c: Client) => put('clients', c),
  deleteClient: async (id: string) => {
    for (const w of await byClient<WeightEntry>('weights', id)) await del('weights', w.id)
    for (const p of await byClient<Photo>('photos', id)) await del('photos', p.id)
    for (const m of await byClient<Measurement>('measurements', id)) await del('measurements', m.id)
    for (const w of await byClient<Workout>('workouts', id)) await del('workouts', w.id)
    for (const p of await byClient<Plan>('plans', id)) await del('plans', p.id)
    for (const f of await byClient<Feedback>('feedback', id)) await del('feedback', f.id)
    await del('clients', id)
  },

  // Тренировки
  listWorkouts: async (clientId: string) => (await byClient<Workout>('workouts', clientId)).sort(byDate),
  saveWorkout: (w: Workout) => put('workouts', w),
  deleteWorkout: (id: string) => del('workouts', id),

  // Программа: назначенные тренировки
  listPlans: async (clientId: string) => (await byClient<Plan>('plans', clientId)).sort(byDate),
  savePlan: (p: Plan) => put('plans', p),
  deletePlan: (id: string) => del('plans', id),

  // Оценка тренировки учеником
  listFeedback: async (clientId: string) => (await byClient<Feedback>('feedback', clientId)).sort(byDate),
  saveFeedback: (f: Feedback) => put('feedback', f),

  // Замеры тела
  listMeasurements: async (clientId: string) => (await byClient<Measurement>('measurements', clientId)).sort(byDate),
  saveMeasurement: (m: Measurement) => put('measurements', m),
  deleteMeasurement: (id: string) => del('measurements', id),

  /** Все события всех учеников (вес, замеры, фото), новые сверху — для панели тренера */
  activity: async (): Promise<ActivityEvent[]> => {
    const [w, m, p, t, f] = await Promise.all([
      all<WeightEntry>('weights'),
      all<Measurement>('measurements'),
      all<Photo>('photos'),
      all<Workout>('workouts'),
      all<Feedback>('feedback'),
    ])
    const finished = new Set(f.map((x) => x.id))
    const photoDays = new Map<string, { clientId: string; date: string; n: number; by?: Author }>()
    for (const x of p) {
      const k = x.clientId + x.date + (x.by ?? '')
      const g = photoDays.get(k) ?? { clientId: x.clientId, date: x.date, n: 0, by: x.by }
      g.n++
      photoDays.set(k, g)
    }
    return [
      ...f.map((x) => ({
        clientId: x.clientId,
        kind: 'feedback' as const,
        date: x.date,
        text: `Тренировка завершена · ${RATING_TEXT[x.rating]}${x.comment ? ` · «${x.comment}»` : ''}`,
      })),
      // Завершённую учеником тренировку второй раз не показываем
      ...t.filter((x) => !finished.has(x.id)).map((x) => ({
        clientId: x.clientId,
        kind: 'workout' as const,
        date: x.date,
        text: `Тренировка · ${x.exercises.length} упр.`,
      })),
      ...w.map((x) => ({ clientId: x.clientId, kind: 'weight' as const, date: x.date, text: `Вес ${x.weightKg} кг${from(x.by)}` })),
      ...m.map((x) => ({ clientId: x.clientId, kind: 'measure' as const, date: x.date, text: `Новые замеры тела${from(x.by)}` })),
      ...[...photoDays.values()].map((g) => ({
        clientId: g.clientId,
        kind: 'photo' as const,
        date: g.date,
        text: `Фото прогресса · ${g.n} шт.${from(g.by)}`,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date))
  },

  // Вес
  listWeights: async (clientId: string) => 
    (await byClient<WeightEntry>('weights', clientId)).sort(
      // За один день записали оба — текущим считаем вес от тренера
      (a, b) => byDate(a, b) || +!!b.by - +!!a.by,
    ),
  saveWeight: (w: WeightEntry) => put('weights', w),
  deleteWeight: (id: string) => del('weights', id),

  // Фото
  listPhotos: async (clientId: string) => (await byClient<Photo>('photos', clientId)).sort(byDate).reverse(),
  savePhoto: (p: Photo) => put('photos', p),
  deletePhoto: (id: string) => del('photos', id),

  // Свои упражнения
  listCustomExercises: () => all<CustomExercise>('exercises'),
  saveCustomExercise: (e: CustomExercise) => put('exercises', e),
  deleteCustomExercise: (id: string) => del('exercises', id),
}

/** Сжимает фото до 1280px по длинной стороне (JPEG), чтобы экономить место. */
export async function compressImage(file: File, maxSide = 1280, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Не удалось сжать фото'))), 'image/jpeg', quality),
  )
}
