// Облако Coach Progress: общие данные тренера и учеников (Cloudflare D1 + KV).
//
// Кто обращается, решает только подпись Telegram, проверенная в index.js:
//   тренер (ID из ALLOWED_IDS) — читает и меняет свои записи;
//   ученик (есть в members)    — читает записи своей карточки (без заметок тренера),
//                                записывает свои тренировки за последние дни и их оценку,
//                                вносит вес, замеры и фото, удаляет из них только внесённые им самим;
//   остальные                  — ничего, пока не откроют приглашение.

import { notifyFinished, notifySettings, telegram } from './notify.js'

const STORES = ['clients', 'weights', 'photos', 'measurements', 'workouts', 'plans', 'feedback', 'exercises']
const ID = /^[\w-]{1,100}$/
const PAGE = 300
const MAX_CHANGES = 200
const MAX_SYNC_BYTES = 1_000_000
const MAX_PHOTO_BYTES = 8 * 1024 * 1024
const MAX_STUDENT_PHOTO_BYTES = 3 * 1024 * 1024 // приложение сжимает снимки, обычно они в 5–10 раз меньше
const INVITE_DAYS = 7
const STUDENT_DAYS = 14 // за сколько прошедших дней ученик может дослать тренировку

class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
const fail = (status, code, message) => {
  throw new ApiError(status, code, message)
}

const photoKey = (coachId, id) => `${coachId}/${id}`

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const newCode = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

const memberOf = (env, tgId) =>
  env.DB.prepare('SELECT coach_id AS coachId, client_id AS clientId FROM members WHERE tg_id = ?').bind(tgId).first()

async function readJson(request) {
  const text = await request.text()
  if (text.length > MAX_SYNC_BYTES) fail(413, 'too_big', 'Слишком большой запрос')
  try {
    const v = JSON.parse(text || '{}')
    if (v && typeof v === 'object') return v
  } catch {
    /* ниже */
  }
  return fail(400, 'bad_request', 'Неверный запрос')
}

/** Ученик открыл приглашение: привязываем его Telegram к карточке. Код срабатывает один раз. */
async function redeem(env, user, code) {
  const hash = await sha256(code)
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ').slice(0, 100) || 'Без имени'
  const now = Date.now()
  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO members (tg_id, coach_id, client_id, name, username, created_at)
         SELECT ?1, coach_id, client_id, ?2, ?3, ?4 FROM invites WHERE hash = ?5 AND expires_at > ?4`,
      ).bind(user.id, name, user.username ?? null, now, hash),
      env.DB.prepare('DELETE FROM invites WHERE hash = ?').bind(hash),
    ])
  } catch (e) {
    if (!/UNIQUE|constraint/i.test(String(e))) throw e
  }
  return memberOf(env, user.id)
}

async function session(request, env, user, isTrainer) {
  const body = await readJson(request)
  if (isTrainer) return { role: 'trainer', coachId: user.id }
  let m = await memberOf(env, user.id)
  const code = typeof body.invite === 'string' ? body.invite : ''
  if (!m && code) {
    m = await redeem(env, user, code)
    if (!m) fail(403, 'invite_bad', 'Приглашение уже использовано или устарело. Попросите у тренера новую ссылку.')
  }
  if (!m) fail(403, 'no_access', 'Приложение открывается по личной ссылке от тренера.')
  return { role: 'student', ...m }
}

/** Приводим изменение к проверенному виду; чужие поля отбрасываем */
function cleanChange(c, now) {
  if (!c || !STORES.includes(c.store) || typeof c.id !== 'string' || !ID.test(c.id)) {
    return fail(400, 'bad_request', 'Неверная запись')
  }
  const at = Math.min(Number.isFinite(c.at) ? Math.max(0, Math.floor(c.at)) : now, now)
  if (c.deleted) return { store: c.store, id: c.id, at, deleted: 1, clientId: c.store === 'clients' ? c.id : null, data: null }
  const d = c.data
  if (!d || typeof d !== 'object' || d.id !== c.id) return fail(400, 'bad_request', 'Неверная запись')
  let clientId = null
  if (c.store === 'clients') clientId = c.id
  else if (c.store !== 'exercises') {
    if (typeof d.clientId !== 'string' || !ID.test(d.clientId)) return fail(400, 'bad_request', 'Неверная запись')
    clientId = d.clientId
  }
  return { store: c.store, id: c.id, at, deleted: 0, clientId, data: d }
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')

// Записи, которые ученик вносит сам. Границы те же, что в приложении (src/limits.ts)
const OWN_STORES = ['weights', 'measurements', 'photos']
const MEASURES = ['chest', 'waist', 'hips', 'thigh', 'arm']
const inRange = (v, min, max) => typeof v === 'number' && v >= min && v <= max

/** Записи веса, замеров и фото, которые уже есть в облаке: чьи они и кто их внёс */
async function ownRows(env, coachId, ids) {
  if (!ids.length) return new Map()
  const { results } = await env.DB.prepare(
    `SELECT store, id, client_id AS clientId, deleted, data->>'by' AS author FROM records
     WHERE coach_id = ? AND store IN ('weights', 'measurements', 'photos') AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(coachId, JSON.stringify(ids))
    .all()
  return new Map(results.map((r) => [`${r.store}:${r.id}`, r]))
}
const isOwn = (row, clientId) => !!row && !row.deleted && row.clientId === clientId && row.author === 'student'

/** Вес, замеры и фото от ученика. row — такая запись уже есть в облаке */
function ownChange(c, clientId, now, row) {
  if (typeof c.id !== 'string' || !ID.test(c.id)) return null
  if (row && !isOwn(row, clientId)) return null // внёс тренер, чужая или уже удалена
  if (c.deleted) return row ? { store: c.store, id: c.id, at: c.at, deleted: true } : null
  const d = c.data
  if (!d || d.clientId !== clientId || !/^\d{4}-\d\d-\d\d$/.test(d.date)) return null
  if (!(Date.parse(d.date) < now + 2 * 86400_000)) return null

  const base = { id: c.id, clientId, date: d.date, by: 'student' }
  if (c.store === 'weights') return inRange(d.weightKg, 20, 400) ? { ...c, data: { ...base, weightKg: d.weightKg } } : null
  if (c.store === 'photos') {
    const note = str(d.note, 200)
    return { ...c, data: { ...base, ...(note ? { note } : {}) } }
  }
  const values = Object.fromEntries(MEASURES.filter((k) => inRange(d.values?.[k], 5, 300)).map((k) => [k, d.values[k]]))
  return Object.keys(values).length ? { ...c, data: { ...base, values } } : null
}

async function studentChanges(env, who, changes) {
  const now = Date.now()
  const own = (c) => OWN_STORES.includes(c?.store)
  const rows = await ownRows(env, who.coachId, changes.filter(own).map((c) => String(c.id)))
  return changes
    .map((c) => (own(c) ? ownChange(c, who.clientId, now, rows.get(`${c.store}:${c.id}`)) : studentChange(c, who.clientId, now)))
    .filter(Boolean)
}

/**
 * Изменения от ученика: собираем запись заново только из разрешённых полей.
 * Чужие карточки, другие виды записей, удаления и старые даты пропускаем молча —
 * ошибка остановила бы у ученика всю синхронизацию.
 */
function studentChange(c, clientId, now) {
  const d = c?.data
  if (!d || c.deleted || !['workouts', 'feedback'].includes(c.store)) return null
  if (d.clientId !== clientId || !/^\d{4}-\d\d-\d\d$/.test(d.date) || c.id !== `${clientId}_${d.date}`) return null
  const age = (now - Date.parse(d.date)) / 86400_000
  if (!(age > -2 && age < STUDENT_DAYS)) return null

  const base = { id: c.id, clientId, date: d.date }
  if (c.store === 'feedback') {
    if (!['bad', 'ok', 'good'].includes(d.rating)) return null
    const comment = str(d.comment, 1000)
    return { ...c, data: { ...base, rating: d.rating, ...(comment ? { comment } : {}) } }
  }
  if (!Array.isArray(d.exercises) || !d.exercises.length) return null
  const exercises = d.exercises.slice(0, 40).map((e) => ({
    id: str(e?.id, 100),
    name: str(e?.name, 200),
    category: str(e?.category, 50),
    sets: (Array.isArray(e?.sets) ? e.sets : []).slice(0, 30).map((s) => ({
      w: str(s?.w, 12),
      r: str(s?.r, 12),
      ...(typeof s?.done === 'boolean' ? { done: s.done } : {}),
    })),
  }))
  return { ...c, data: { ...base, exercises } }
}

async function push(env, coachId, changes) {
  const now = Date.now()
  const list = changes.map((c) => cleanChange(c, now))
  // Побеждает более поздняя правка. Номер rev растёт всегда — так проигравшее устройство получит верную версию обратно.
  const stmts = [
    env.DB.prepare(
      `INSERT INTO records (coach_id, store, id, client_id, data, deleted, updated_at, rev)
       SELECT ?1, j.value->>'store', j.value->>'id', j.value->>'clientId',
              CASE WHEN j.value->>'deleted' = 1 THEN NULL ELSE j.value->'data' END,
              j.value->>'deleted', j.value->>'at',
              (SELECT COALESCE(MAX(rev), 0) FROM records WHERE coach_id = ?1) + 1 + j.key
       FROM json_each(?2) AS j WHERE true
       ON CONFLICT (coach_id, store, id) DO UPDATE SET
         data       = CASE WHEN excluded.updated_at >= updated_at THEN excluded.data ELSE data END,
         deleted    = CASE WHEN excluded.updated_at >= updated_at THEN excluded.deleted ELSE deleted END,
         client_id  = COALESCE(client_id, excluded.client_id),
         updated_at = MAX(updated_at, excluded.updated_at),
         rev        = excluded.rev`,
    ).bind(coachId, JSON.stringify(list)),
  ]
  // Удалили ученика — сразу закрываем ему доступ
  for (const c of list) {
    if (c.store !== 'clients' || !c.deleted) continue
    stmts.push(
      env.DB.prepare('DELETE FROM members WHERE coach_id = ? AND client_id = ?').bind(coachId, c.id),
      env.DB.prepare('DELETE FROM invites WHERE coach_id = ? AND client_id = ?').bind(coachId, c.id),
    )
  }
  await env.DB.batch(stmts)
  for (const c of list) if (c.store === 'photos' && c.deleted) await env.PHOTOS.delete(photoKey(coachId, c.id))
}

async function pull(env, who, since) {
  const student = who.role === 'student'
  // Заметки тренера ученику не отдаём никогда
  const sql = student
    ? `SELECT store, id, deleted, rev, CASE store WHEN 'clients' THEN json_remove(data, '$.notes') ELSE data END AS data
       FROM records WHERE coach_id = ? AND client_id = ? AND rev > ? AND store <> 'exercises' ORDER BY rev LIMIT ${PAGE}`
    : `SELECT store, id, deleted, rev, data FROM records WHERE coach_id = ? AND rev > ? ORDER BY rev LIMIT ${PAGE}`
  const args = student ? [who.coachId, who.clientId, since] : [who.coachId, since]
  const { results } = await env.DB.prepare(sql).bind(...args).all()
  // data уже в JSON — вставляем строкой, без лишнего разбора
  const records = results.map(
    (r) =>
      `{"store":${JSON.stringify(r.store)},"id":${JSON.stringify(r.id)},` +
      (r.deleted ? '"deleted":true}' : `"data":${r.data}}`),
  )
  const cursor = results.length ? results[results.length - 1].rev : since
  return `{"cursor":${cursor},"more":${results.length === PAGE},"records":[${records.join(',')}]}`
}

async function sync(request, env, who, ctx) {
  const body = await readJson(request)
  const changes = body.changes ?? []
  if (!Array.isArray(changes) || changes.length > MAX_CHANGES) fail(400, 'bad_request', 'Неверный запрос')
  if (changes.length) {
    const allowed = who.role === 'trainer' ? changes : await studentChanges(env, who, changes)
    if (allowed.length) await push(env, who.coachId, allowed)
    // Ученик поставил оценку — сообщаем тренеру; ответ приложению это не задерживает
    if (who.role === 'student') {
      for (const c of allowed)
        if (c.store === 'feedback')
          ctx.waitUntil(notifyFinished(env, who.coachId, who.clientId, c.data).catch((e) => console.error(e)))
    }
  }
  const since = Number.isSafeInteger(body.since) && body.since > 0 ? body.since : 0
  return pull(env, who, since)
}

async function clientExists(env, coachId, clientId) {
  if (typeof clientId !== 'string' || !ID.test(clientId)) return false
  return !!(await env.DB.prepare("SELECT 1 FROM records WHERE coach_id = ? AND store = 'clients' AND id = ? AND deleted = 0")
    .bind(coachId, clientId)
    .first())
}

async function invite(request, env, who) {
  const { clientId } = await readJson(request)
  if (!(await clientExists(env, who.coachId, clientId))) fail(404, 'no_client', 'Карточка ученика ещё не в облаке')
  const taken = await env.DB.prepare('SELECT 1 FROM members WHERE coach_id = ? AND client_id = ?').bind(who.coachId, clientId).first()
  if (taken) fail(409, 'connected', 'Ученик уже подключён. Чтобы пригласить заново, сначала закройте доступ.')

  const me = await telegram(env, 'getMe')
    .then((r) => r.json())
    .catch(() => ({}))
  const bot = me.result?.username || env.BOT_USERNAME
  if (!bot) fail(502, 'telegram', 'Telegram не отвечает, попробуйте ещё раз')

  const code = newCode()
  const expiresAt = Date.now() + INVITE_DAYS * 86400_000
  // Новая ссылка отменяет прежнюю
  await env.DB.prepare(
    `INSERT INTO invites (hash, coach_id, client_id, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (coach_id, client_id) DO UPDATE SET hash = excluded.hash, expires_at = excluded.expires_at`,
  )
    .bind(await sha256(code), who.coachId, clientId, expiresAt)
    .run()
  return { link: `https://t.me/${bot}?startapp=${code}`, expiresAt }
}

async function access(request, env, who) {
  const { clientId } = await readJson(request)
  const [m, i] = await env.DB.batch([
    env.DB.prepare('SELECT name, username, created_at AS since FROM members WHERE coach_id = ? AND client_id = ?').bind(who.coachId, String(clientId)),
    env.DB.prepare('SELECT expires_at AS expiresAt FROM invites WHERE coach_id = ? AND client_id = ? AND expires_at > ?').bind(who.coachId, String(clientId), Date.now()),
  ])
  return { member: m.results[0] ?? null, invite: i.results[0] ?? null }
}

async function revoke(request, env, who) {
  const { clientId } = await readJson(request)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM members WHERE coach_id = ? AND client_id = ?').bind(who.coachId, String(clientId)),
    env.DB.prepare('DELETE FROM invites WHERE coach_id = ? AND client_id = ?').bind(who.coachId, String(clientId)),
  ])
  return { ok: true }
}

async function putPhoto(request, env, who, id) {
  const student = who.role === 'student'
  const type = request.headers.get('content-type') || ''
  if (!/^image\/(jpeg|png|webp)$/.test(type)) fail(400, 'bad_request', 'Это не фото')
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > (student ? MAX_STUDENT_PHOTO_BYTES : MAX_PHOTO_BYTES))
    fail(413, 'too_big', 'Фото слишком большое')
  if (student) {
    const row = (await ownRows(env, who.coachId, [id])).get(`photos:${id}`)
    // Чужой снимок не трогаем. Отвечаем без ошибки: иначе у ученика встанет вся очередь,
    // если тренер удалил фото, пока оно отправлялось повторно
    if (row && !isOwn(row, who.clientId)) return { ok: true, skipped: true }
  }
  await env.PHOTOS.put(photoKey(who.coachId, id), bytes, { metadata: { type } })
  return { ok: true }
}

async function getPhoto(env, who, id, headers) {
  const row = await env.DB.prepare("SELECT client_id AS clientId FROM records WHERE coach_id = ? AND store = 'photos' AND id = ? AND deleted = 0")
    .bind(who.coachId, id)
    .first()
  if (!row || (who.role === 'student' && row.clientId !== who.clientId)) fail(404, 'no_photo', 'Фото не найдено')
  const { value, metadata } = await env.PHOTOS.getWithMetadata(photoKey(who.coachId, id), { type: 'stream' })
  if (!value) fail(404, 'no_photo', 'Фото не найдено')
  return new Response(value, {
    headers: { ...headers, 'Content-Type': metadata?.type || 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}

/** Все запросы /api/*. user — уже проверенный пользователь Telegram. */
export async function handleApi(request, env, path, user, isTrainer, cors, ctx) {
  const headers = { ...cors, 'Cache-Control': 'no-store' }
  const json = (body, status = 200) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    })
  try {
    if (!env.DB || !env.PHOTOS) fail(503, 'not_configured', 'Облако ещё не настроено')
    if (!user?.id) fail(401, 'bad_signature', 'Закройте приложение и откройте его заново через бота')

    if (path === '/api/session' && request.method === 'POST') return json(await session(request, env, user, isTrainer))

    const member = isTrainer ? null : await memberOf(env, user.id)
    if (!isTrainer && !member) fail(403, 'no_access', 'Приложение открывается по личной ссылке от тренера.')
    const who = isTrainer ? { role: 'trainer', coachId: user.id } : { role: 'student', ...member }

    const photo = /^\/api\/photo\/([\w-]{1,100})$/.exec(path)
    if (photo && request.method === 'GET') return await getPhoto(env, who, photo[1], headers)
    if (photo && request.method === 'PUT') return json(await putPhoto(request, env, who, photo[1]))

    if (request.method === 'POST') {
      if (path === '/api/sync') return json(await sync(request, env, who, ctx))
      if (path === '/api/notify') return json(await notifySettings(env, user, who, await readJson(request), fail))
      if (['/api/invite', '/api/access', '/api/revoke'].includes(path)) {
        if (who.role !== 'trainer') fail(403, 'trainer_only', 'Это может только тренер')
        return json(await { '/api/invite': invite, '/api/access': access, '/api/revoke': revoke }[path](request, env, who))
      }
    }
    return fail(404, 'not_found', 'Не найдено')
  } catch (e) {
    if (e instanceof ApiError) return json({ code: e.code, error: e.message }, e.status)
    console.error(e)
    return json({ code: 'server', error: 'Облако временно недоступно, попробуйте позже' }, 500)
  }
}
