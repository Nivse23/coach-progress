// Проверка облака на локальной копии сервера: node worker/test/cloud.test.mjs [адрес]
// Напоминания проверяются, если сервер запущен с --test-scheduled и в .dev.vars есть TG_API="http://127.0.0.1:8798"
// (вместо Telegram отвечает эта проверка).
// Перед запуском: worker/.dev.vars с BOT_TOKEN="1:TEST", ALLOWED_IDS="100,200", BOT_USERNAME="test_bot"
import { createHmac, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

const URL_ = process.argv[2] ?? 'http://127.0.0.1:8799'
const TOKEN = '1:TEST'
export function sign(user, extra = {}, { token = TOKEN, at = Date.now() } = {}) {
  const p = { user: JSON.stringify(user), auth_date: String(Math.floor(at / 1000)), ...extra }
  const check = Object.keys(p).sort().map((k) => `${k}=${p[k]}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  return new URLSearchParams({ ...p, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString()
}
const run = randomBytes(4).toString('hex')
const uid = () => 1e9 + Math.floor(Math.random() * 1e9)
const COACH = { id: 100, first_name: 'Тренер' }
const COACH2 = { id: 200, first_name: 'Другой тренер' }
const ann = { id: uid(), first_name: 'Аня', username: 'anya' }
const bob = { id: uid(), first_name: 'Боб' }
const eve = { id: uid(), first_name: 'Ева' }

async function call(user, path, body, opt = {}) {
  const r = await fetch(URL_ + path, {
    method: opt.method ?? 'POST',
    headers: { ...(user ? { Authorization: 'tma ' + (typeof user === 'string' ? user : sign(user)) } : {}), ...(opt.type ? { 'Content-Type': opt.type } : {}) },
    body: opt.raw ?? (opt.method === 'GET' ? undefined : JSON.stringify(body ?? {})),
  })
  const type = r.headers.get('content-type') || ''
  return { status: r.status, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }
}
// Вместо Telegram: запоминаем сообщения; blocked — кто заблокировал бота, broken — «Telegram не отвечает»
const sent = [], blocked = new Set()
let broken = false
const fake = createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c
  if (q.url.endsWith('/getMe')) return r.end('{"ok":true,"result":{"username":"test_bot"}}')
  const m = JSON.parse(b)
  if (broken) { r.statusCode = 500; return r.end('{}') }
  if (blocked.has(m.chat_id)) { r.statusCode = 403; return r.end('{"ok":false,"description":"Forbidden: bot was blocked by the user"}') }
  sent.push(m); r.end('{"ok":true}')
}).listen(8798, '127.0.0.1')
const inbox = async (id, count = 0) => { // ждём count сообщений человеку id и забираем их
  for (let k = 0; k < 30 && sent.filter((m) => m.chat_id === id).length < count; k++) await new Promise((r) => setTimeout(r, 50))
  if (!count) await new Promise((r) => setTimeout(r, 300))
  const out = sent.filter((m) => m.chat_id === id); for (const m of out) sent.splice(sent.indexOf(m), 1)
  return out
}
const cron = async () => assert.equal((await fetch(URL_ + '/__scheduled?cron=*')).status, 200)
const ch = (store, id, data, at = Date.now()) => ({ store, id, at, ...(data ? { data: { id, ...data } } : { deleted: true }) })
let n = 0
const ok = async (name, f) => { await f(); n++; console.log('ok', name) }

const A = `a-${run}`, B = `b-${run}`
let cur = 0

await ok('без подписи, с чужим токеном и со старой подписью не пускает', async () => {
  assert.equal((await call(null, '/api/sync')).status, 401)
  assert.equal((await call(sign(COACH, {}, { token: '2:X' }), '/api/sync')).status, 401)
  assert.equal((await call(sign(COACH, {}, { at: Date.now() - 25 * 3600e3 }), '/api/sync')).status, 401)
  assert.equal((await call(sign(ann).replace(String(ann.id), '100'), '/api/sync')).status, 401)
})
await ok('посторонний ничего не видит', async () => {
  for (const p of ['/api/session', '/api/sync', '/api/invite', '/api/access', '/api/revoke']) assert.equal((await call(eve, p, { clientId: A })).status, 403, p)
  assert.equal((await call(eve, '/api/session', { invite: 'nope' })).body.code, 'invite_bad')
})
await ok('тренер загружает и получает записи', async () => {
  const start = (await drain(COACH, 0)).cursor
  const r = await call(COACH, '/api/sync', { since: start, changes: [
    ch('clients', A, { firstName: 'Аня', lastName: '', notes: 'СЕКРЕТ', phone: '1', createdAt: 'x' }),
    ch('clients', B, { firstName: 'Боб', lastName: '', notes: 'СЕКРЕТ2', createdAt: 'x' }),
    ch('weights', `wa-${run}`, { clientId: A, date: '2026-01-01', weightKg: 60 }),
    ch('weights', `wb-${run}`, { clientId: B, date: '2026-01-01', weightKg: 90 }),
    ch('workouts', `${A}_2026-01-01`, { clientId: A, date: '2026-01-01', exercises: [{ name: 'Жим "лёжа"' }] }),
    ch('photos', `pa-${run}`, { clientId: A, date: '2026-01-01' }),
    ch('photos', `pb-${run}`, { clientId: B, date: '2026-01-01' }),
    ch('plans', `${A}_2026-01-02`, { clientId: A, date: '2026-01-02', items: [{ name: 'Присед', sets: '4', reps: '8–10', weight: '60' }] }),
    ch('plans', `${B}_2026-01-02`, { clientId: B, date: '2026-01-02', items: [] }),
    ch('exercises', `e-${run}`, { category: 'chest', name: 'Своё' }),
  ] })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.records.length, 10)
  assert.equal(r.body.records.find((x) => x.store === 'workouts').data.exercises[0].name, 'Жим "лёжа"')
  assert.equal(r.body.cursor, start + 10)
  cur = r.body.cursor
})
await ok('другой тренер не видит чужих записей', async () => {
  const s = JSON.stringify((await drain(COACH2, 0)).records)
  assert.ok(!s.includes(run))
  assert.equal((await call(COACH2, '/api/invite', { clientId: A })).status, 404)
  assert.equal((await call(COACH2, `/api/photo/pa-${run}`, null, { method: 'GET' })).status, 404)
})
await ok('фото загружается и скачивается', async () => {
  for (const id of ['pa', 'pb']) assert.equal((await call(COACH, `/api/photo/${id}-${run}`, null, { method: 'PUT', type: 'image/jpeg', raw: Buffer.from('JPEG-' + id) })).status, 200)
  assert.equal((await call(COACH, `/api/photo/pa-${run}`, null, { method: 'GET' })).body.toString(), 'JPEG-pa')
  assert.equal((await call(COACH, `/api/photo/pa-${run}`, null, { method: 'PUT', type: 'text/html', raw: 'x' })).status, 400)
})
let link
await ok('приглашение: новая ссылка отменяет старую, срабатывает один раз', async () => {
  const code = (r) => new URL(r.body.link).searchParams.get('startapp')
  const first = await call(COACH, '/api/invite', { clientId: A })
  assert.equal(first.status, 200, JSON.stringify(first.body))
  link = code(await call(COACH, '/api/invite', { clientId: A }))
  assert.match(link, /^[\w-]{32}$/)
  assert.equal((await call(eve, '/api/session', { invite: code(first) })).status, 403)
  assert.ok((await call(COACH, '/api/access', { clientId: A })).body.invite)
  const both = await Promise.all([call(ann, '/api/session', { invite: link }), call(ann, '/api/session', { invite: link })])
  assert.ok(both.some((r) => r.body.role === 'student' && r.body.clientId === A))
  assert.equal((await call(eve, '/api/session', { invite: link })).status, 403)
  assert.equal((await call(ann, '/api/session', { invite: link })).body.clientId, A)
  const acc = (await call(COACH, '/api/access', { clientId: A })).body
  assert.equal(acc.member.name, 'Аня'); assert.equal(acc.invite, null)
  assert.equal((await call(COACH, '/api/invite', { clientId: A })).status, 409)
})
await ok('два человека одновременно по одной ссылке — войдёт один', async () => {
  const c = new URL((await call(COACH, '/api/invite', { clientId: B })).body.link).searchParams.get('startapp')
  const r = await Promise.all([bob, eve].map((u) => call(u, '/api/session', { invite: c })))
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 403])
  await call(COACH, '/api/revoke', { clientId: B })
  const c2 = new URL((await call(COACH, '/api/invite', { clientId: B })).body.link).searchParams.get('startapp')
  assert.equal((await call(bob, '/api/session', { invite: c2 })).body.clientId, B)
})
await ok('ученик видит только своё и без заметок', async () => {
  const r = await drain(ann, 0)
  const s = JSON.stringify(r.records)
  assert.deepEqual(r.records.map((x) => x.store).sort(), ['clients', 'photos', 'plans', 'weights', 'workouts'])
  assert.equal(r.records.find((x) => x.store === 'plans').data.items[0].reps, '8–10')
  assert.ok(!s.includes('СЕКРЕТ') && !s.includes(B) && !s.includes('Своё'))
  assert.equal((await call(ann, `/api/photo/pa-${run}`, null, { method: 'GET' })).status, 200)
  assert.equal((await call(ann, `/api/photo/pb-${run}`, null, { method: 'GET' })).status, 404)
})
await ok('ученик не может изменить чужое, программу, карточку и старые дни', async () => {
  const day = (n) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10)
  const before = JSON.stringify((await drain(COACH, 0)).records)
  const w = (c, d) => ch('workouts', `${c}_${d}`, { clientId: c, date: d, exercises: [{ id: 'x', name: 'Взлом', sets: [] }] })
  const r = await call(ann, '/api/sync', { changes: [
    // вне границ, чужая карточка, будущая дата, подмена и удаление записей тренера и чужих
    ch('weights', `x1-${run}`, { clientId: A, date: day(0), weightKg: 1 }), ch('weights', `x2-${run}`, { clientId: A, date: day(0), weightKg: '70' }),
    ch('weights', `x3-${run}`, { clientId: B, date: day(0), weightKg: 70 }), ch('weights', `x4-${run}`, { clientId: A, date: day(5), weightKg: 70 }),
    ch('weights', `wa-${run}`, { clientId: A, date: day(0), weightKg: 70 }), ch('weights', `wa-${run}`), ch('weights', `none-${run}`),
    ch('weights', `wb-${run}`, { clientId: A, date: day(0), weightKg: 70 }), ch('weights', `wb-${run}`), ch('weights', "x' OR 1", { clientId: A, date: day(0), weightKg: 70 }),
    ch('measurements', `x5-${run}`, { clientId: A, date: day(0), values: { hack: 50, waist: 1000 } }), ch('photos', `pb-${run}`, { clientId: A, date: day(0) }), ch('photos', `pb-${run}`),
    ch('clients', A, { firstName: 'Взлом' }), ch('clients', A), ch('plans', `${A}_2026-01-02`), ch('photos', `pa-${run}`),
    ch('plans', `${A}_${day(0)}`, { clientId: A, date: day(0), items: [] }),
    w(B, day(0)), w(A, day(-20)), w(A, day(5)), ch('workouts', `${A}_2026-01-01`),
    ch('workouts', `${B}_${day(0)}`, { clientId: A, date: day(0), exercises: [{}] }),
    ch('feedback', `${A}_${day(0)}`, { clientId: A, date: day(0), rating: 'hack' }), null,
  ] })
  assert.equal(r.status, 200)
  assert.equal(JSON.stringify((await drain(COACH, 0)).records), before)
  for (const id of ['pa', 'pb']) {
    assert.equal((await call(ann, `/api/photo/${id}-${run}`, null, { method: 'PUT', type: 'image/jpeg', raw: 'x' })).body.skipped, true)
    assert.equal((await call(COACH, `/api/photo/${id}-${run}`, null, { method: 'GET' })).body.toString(), 'JPEG-' + id)
  }
  for (const p of ['/api/invite', '/api/revoke', '/api/access']) assert.equal((await call(ann, p, { clientId: A })).status, 403)
})
await ok('ученик записывает свою тренировку и оценку, лишние поля отбрасываются', async () => {
  const d = new Date().toISOString().slice(0, 10), id = `${A}_${d}`
  const since = (await drain(COACH, 0)).cursor
  await call(ann, '/api/sync', { changes: [
    ch('workouts', id, { clientId: A, date: d, evil: 1, exercises: [{ id: 'e', name: 'Присед', category: 'quads', evil: 2, sets: [{ w: '60', r: '9', done: true, evil: 3 }, { w: 5, r: 'x'.repeat(99) }] }] }),
    ch('feedback', id, { clientId: A, date: d, rating: 'good', comment: 'Легко', evil: 4 }),
  ] })
  const r = (await drain(COACH, since)).records
  assert.deepEqual(r.map((x) => x.data), [
    { id, clientId: A, date: d, exercises: [{ id: 'e', name: 'Присед', category: 'quads', sets: [{ w: '60', r: '9', done: true }, { w: '', r: 'x'.repeat(12) }] }] },
    { id, clientId: A, date: d, rating: 'good', comment: 'Легко' },
  ])
  assert.ok(!JSON.stringify((await drain(bob, 0)).records).includes('Легко'))
})
await ok('ученик вносит вес, замеры и фото с пометкой, удаляет только своё', async () => {
  const d = '2026-03-01', ids = ['sw', 'sm', 'sp'].map((x) => `${x}-${run}`)
  let since = (await drain(COACH, 0)).cursor
  assert.equal((await call(ann, `/api/photo/${ids[2]}`, null, { method: 'PUT', type: 'image/jpeg', raw: 'МОЁ' })).body.ok, true)
  await call(ann, '/api/sync', { changes: [
    ch('weights', ids[0], { clientId: A, date: d, weightKg: 70.5, evil: 1 }),
    ch('measurements', ids[1], { clientId: A, date: d, values: { waist: 70, hack: 1 }, by: 'trainer' }),
    ch('photos', ids[2], { clientId: A, date: d, note: 'Спереди' }),
  ] })
  let r = await drain(COACH, since)
  const base = { clientId: A, date: d, by: 'student' }
  assert.deepEqual(r.records.map((x) => x.data), [
    { id: ids[0], ...base, weightKg: 70.5 }, { id: ids[1], ...base, values: { waist: 70 } }, { id: ids[2], ...base, note: 'Спереди' },
  ])
  assert.equal((await call(COACH, `/api/photo/${ids[2]}`, null, { method: 'GET' })).body.toString(), 'МОЁ')
  assert.equal((await call(bob, `/api/photo/${ids[2]}`, null, { method: 'GET' })).status, 404)
  // чужой ученик не удалит, сам — удалит, и снимок сотрётся
  await call(bob, '/api/sync', { changes: ids.map((id, i) => ch(['weights', 'measurements', 'photos'][i], id)) })
  assert.equal((await drain(COACH, r.cursor)).records.length, 0)
  await call(ann, '/api/sync', { changes: [ch('weights', ids[0]), ch('photos', ids[2])] })
  r = await drain(COACH, r.cursor)
  assert.deepEqual(r.records.map((x) => [x.id, x.deleted]), [[ids[0], true], [ids[2], true]])
  assert.equal((await call(COACH, `/api/photo/${ids[2]}`, null, { method: 'GET' })).status, 404)
  // удалённое не воскресает
  await call(ann, '/api/sync', { changes: [ch('weights', ids[0], { clientId: A, date: d, weightKg: 70 })] })
  assert.equal((await drain(COACH, r.cursor)).records.length, 0)
  await call(COACH, '/api/sync', { changes: [ch('measurements', ids[1])] })
})
await ok('тренеру приходит одно сообщение о завершённой тренировке', async () => {
  const [m] = await inbox(100, 1)
  assert.match(m.text, /^Аня: тренировка завершена\n.+ · 💪 хорошо\nСделано 2 из 2 подх\.\n\n«Легко»$/)
  assert.ok(m.reply_markup.inline_keyboard[0][0].web_app.url.startsWith('https://'))
  const d = new Date().toISOString().slice(0, 10), id = `${A}_${d}`
  const fb = (rating) => call(ann, '/api/sync', { changes: [ch('feedback', id, { clientId: A, date: d, rating })] })
  await fb('ok'); assert.equal((await inbox(100)).length, 0)
  assert.equal((await call(COACH, '/api/notify', { enabled: false })).body.enabled, false)
  const y = new Date(Date.now() - 86400e3).toISOString().slice(0, 10)
  await call(ann, '/api/sync', { changes: [ch('feedback', `${A}_${y}`, { clientId: A, date: y, rating: 'bad' })] })
  assert.equal((await inbox(100)).length, 0)
  assert.equal((await call(COACH, '/api/notify', { enabled: true })).body.enabled, true); await inbox(100, 1)
})
await ok('напоминание приходит в свой час один раз, без разрешения — не приходит', async () => {
  // Часовой пояс, где сейчас полдень
  const off = 12 - new Date().getUTCHours(), tz = off === 0 ? 'UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`
  const d = new Date(Date.now() + off * 3600e3).toISOString().slice(0, 10), id = `${B}_${d}`
  await call(COACH, '/api/sync', { changes: [ch('plans', id, { clientId: B, date: d, note: 'Разминка', items: [{ name: 'Присед', sets: '4', reps: '8–10', weight: '60' }, { name: 'Планка', sets: '1', reps: '', weight: '' }] })] })
  assert.equal((await call(eve, '/api/notify', { enabled: true })).status, 403)
  assert.equal((await call(bob, '/api/notify', { tz })).body.enabled, false)
  await cron(); assert.equal((await inbox(bob.id)).length, 0)
  blocked.add(bob.id)
  assert.equal((await call(bob, '/api/notify', { enabled: true, tz })).body.code, 'bot_denied')
  assert.equal((await call(bob, '/api/notify')).body.enabled, false)
  blocked.clear()
  assert.deepEqual((await call(bob, '/api/notify', { enabled: true, hour: 15, tz: tz })).body, { enabled: true, hour: 15 })
  assert.match((await inbox(bob.id, 1))[0].text, /Напоминания включены/)
  await cron(); assert.equal((await inbox(bob.id)).length, 0, 'ещё рано')
  await call(bob, '/api/notify', { hour: 11, tz: 'Нет/Такого' })
  broken = true; await cron(); await inbox(bob.id); broken = false // сбой Telegram — повторит в следующий раз
  await cron()
  assert.equal((await inbox(bob.id, 1))[0].text, 'Сегодня тренировка 💪\n\n• Присед — 4 × 8–10 · 60 кг\n• Планка — 1 подх.\n\nРазминка')
  await cron(); assert.equal((await inbox(bob.id)).length, 0, 'второй раз не приходит')
})
await ok('начатую тренировку не напоминаем, заблокировавшему бота выключаем', async () => {
  const off = 12 - new Date().getUTCHours(), tz = off === 0 ? 'UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`
  const d = new Date(Date.now() + off * 3600e3).toISOString().slice(0, 10), id = `${A}_${d}`
  await call(ann, '/api/notify', { enabled: true, hour: 9, tz }); await inbox(ann.id, 1)
  const plan = ch('plans', id, { clientId: A, date: d, items: [{ name: 'Жим', sets: '3', reps: '10', weight: '' }] })
  await call(COACH, '/api/sync', { changes: [plan, ch('workouts', id, { clientId: A, date: d, exercises: [] })] })
  await cron(); assert.equal((await inbox(ann.id)).length, 0)
  await call(COACH, '/api/sync', { changes: [ch('workouts', id), ch('feedback', id)] })
  blocked.add(ann.id); await cron(); await inbox(ann.id)
  assert.equal((await call(ann, '/api/notify')).body.enabled, false)
  await call(COACH, '/api/sync', { changes: [ch('plans', id)] })
})
await ok('побеждает поздняя правка, проигравший получает верную версию', async () => {
  const id = `wa-${run}`
  await call(COACH, '/api/sync', { since: cur, changes: [ch('weights', id, { clientId: A, date: '2026-01-01', weightKg: 61 })] })
  const r = await call(COACH, '/api/sync', { since: (await drain(COACH, cur)).cursor, changes: [ch('weights', id, { clientId: A, date: '2026-01-01', weightKg: 1 }, 1)] })
  assert.equal(r.body.records.length, 1); assert.equal(r.body.records[0].data.weightKg, 61)
})
await ok('удаление доходит до ученика, фото стирается', async () => {
  const before = (await drain(ann, 0)).cursor
  await call(COACH, '/api/sync', { since: 0, changes: [ch('photos', `pa-${run}`), ch('weights', `wa-${run}`)] })
  const r = await drain(ann, before)
  assert.deepEqual(r.records.map((x) => [x.store, x.deleted]), [['photos', true], ['weights', true]])
  assert.equal((await call(ann, `/api/photo/pa-${run}`, null, { method: 'GET' })).status, 404)
})
await ok('плохие записи отклоняются', async () => {
  for (const c of [ch('hack', 'x', {}), ch('weights', 'x', {}), ch('weights', "x' OR 1", { clientId: A }), { store: 'weights', id: 'x', data: { id: 'y', clientId: A } }, null])
    assert.equal((await call(COACH, '/api/sync', { changes: [c] })).status, 400)
})
await ok('много записей приходит страницами без потерь', async () => {
  const s = (await drain(COACH, 0)).cursor
  for (let k = 0; k < 4; k++) await call(COACH, '/api/sync', { since: s, changes: Array.from({ length: 200 }, (_, i) => ch('weights', `m${k}-${i}-${run}`, { clientId: B, date: '2026-01-01', weightKg: i })) })
  const r = await drain(COACH, s)
  assert.equal(new Set(r.records.map((x) => x.id)).size, 800); assert.equal(r.records.length, 800)
})
await ok('закрытие доступа и удаление ученика действуют сразу', async () => {
  await call(COACH, '/api/revoke', { clientId: A })
  assert.equal((await call(ann, '/api/sync')).status, 403)
  await call(COACH, '/api/sync', { changes: [ch('clients', B)] })
  assert.equal((await call(bob, '/api/sync')).status, 403)
  assert.equal((await call(COACH, '/api/invite', { clientId: B })).status, 404)
})
await ok('старая отправка файлов по-прежнему закрыта для посторонних', async () => {
  const fd = new FormData(); fd.append('initData', sign(ann)); fd.append('file', new File(['x'], 'a.xlsx'))
  assert.equal((await fetch(URL_, { method: 'POST', body: fd })).status, 403)
  assert.equal((await fetch(URL_)).status, 405)
})
fake.close()
console.log(`Все проверки пройдены: ${n}`)

async function drain(user, since) {
  const records = []
  for (;;) {
    const { status, body } = await call(user, '/api/sync', { since })
    assert.equal(status, 200, JSON.stringify(body))
    records.push(...body.records); since = body.cursor
    if (!body.more) return { records, cursor: since }
  }
}
