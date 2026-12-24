// Сообщения от бота: ученику — «сегодня тренировка», тренеру — «ученик завершил тренировку».

const LAST_HOUR = 21 // позже не беспокоим
const PER_RUN = 40 // бесплатный тариф: не больше 50 внешних запросов за один запуск
const KEEP_DAYS = 40
const RATINGS = { bad: '😣 плохо', ok: '😐 нормально', good: '💪 хорошо' }

export const telegram = (env, method, body) =>
  fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })

/** 'ok' — доставлено, 'denied' — человек не разрешил боту писать, 'error' — временный сбой */
async function send(env, chatId, text, button) {
  try {
    const res = await telegram(env, 'sendMessage', {
      chat_id: chatId,
      text: text.slice(0, 4000),
      ...(button && env.APP_URL ? { reply_markup: { inline_keyboard: [[{ text: button, web_app: { url: env.APP_URL } }]] } } : {}),
    })
    if (res.ok) return 'ok'
    const err = await res.json().catch(() => ({}))
    console.error('sendMessage', res.status, err.description)
    return res.status === 403 || /chat not found/i.test(err.description || '') ? 'denied' : 'error'
  } catch (e) {
    console.error('sendMessage', e)
    return 'error'
  }
}

/** Занимает отправку: true — такого сообщения ещё не было */
const claim = async (env, key) =>
  (await env.DB.prepare('INSERT OR IGNORE INTO notices (key, at) VALUES (?, ?)').bind(key, Date.now()).run()).meta.changes === 1
const release = (env, key) => env.DB.prepare('DELETE FROM notices WHERE key = ?').bind(key).run()

const validTz = (tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return typeof tz === 'string' && tz.length <= 60
  } catch {
    return false
  }
}

function localTime(tz, now) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  )
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}

/** Настройки: без полей — прочитать, с полями — изменить. fail — ошибка с понятным текстом */
export async function notifySettings(env, user, who, body, fail) {
  const trainer = who.role === 'trainer'
  const row = await env.DB.prepare('SELECT enabled, hour, tz FROM notify WHERE tg_id = ?').bind(user.id).first()
  const old = row ?? { enabled: trainer ? 1 : 0, hour: 9, tz: 'UTC' }
  const next = {
    enabled: typeof body.enabled === 'boolean' ? Number(body.enabled) : old.enabled,
    hour: Number.isInteger(body.hour) && body.hour >= 6 && body.hour <= 20 ? body.hour : old.hour,
    tz: body.tz && validTz(body.tz) ? body.tz : old.tz,
  }
  if (next.enabled && !old.enabled) {
    // Сразу убеждаемся, что бот может писать этому человеку
    const r = await send(
      env,
      user.id,
      trainer
        ? 'Уведомления включены. Напишу, когда ученик завершит тренировку.'
        : 'Напоминания включены. Напишу в день тренировки, которую назначит тренер.',
    )
    if (r === 'denied') fail(409, 'bot_denied', 'Бот пока не может вам писать. Откройте чат с ботом, нажмите «Старт» и попробуйте ещё раз')
    if (r === 'error') fail(502, 'telegram', 'Telegram не отвечает, попробуйте ещё раз')
  }
  const changed = next.enabled !== old.enabled || next.hour !== old.hour || next.tz !== old.tz
  if (changed && (row || body.enabled !== undefined)) {
    await env.DB.prepare(
      `INSERT INTO notify (tg_id, enabled, hour, tz) VALUES (?, ?, ?, ?)
       ON CONFLICT (tg_id) DO UPDATE SET enabled = excluded.enabled, hour = excluded.hour, tz = excluded.tz`,
    )
      .bind(user.id, next.enabled, next.hour, next.tz)
      .run()
  }
  return { enabled: !!next.enabled, hour: next.hour }
}

const isDone = (s) => s.done ?? !!(String(s.w ?? '').trim() || String(s.r ?? '').trim())
const fmtDate = (d) => new Date(d + 'T12:00Z').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** Ученик завершил тренировку — пишем тренеру, один раз на тренировку */
export async function notifyFinished(env, coachId, clientId, feedback) {
  const off = await env.DB.prepare('SELECT 1 FROM notify WHERE tg_id = ? AND enabled = 0').bind(coachId).first()
  if (off) return
  const key = `done:${coachId}:${feedback.id}`
  if (!(await claim(env, key))) return
  const { results } = await env.DB.prepare(
    "SELECT store, data FROM records WHERE coach_id = ?1 AND deleted = 0 AND ((store = 'clients' AND id = ?2) OR (store = 'workouts' AND id = ?3))",
  )
    .bind(coachId, clientId, feedback.id)
    .all()
  const get = (s) => JSON.parse(results.find((r) => r.store === s)?.data ?? 'null')
  const c = get('clients')
  const sets = (get('workouts')?.exercises ?? []).flatMap((e) => e.sets ?? [])
  const name = [c?.firstName, c?.lastName].filter(Boolean).join(' ') || 'Ученик'
  const text = [
    `${name}: тренировка завершена`,
    `${fmtDate(feedback.date)} · ${RATINGS[feedback.rating]}`,
    ...(sets.length ? [`Сделано ${sets.filter(isDone).length} из ${sets.length} подх.`] : []),
    ...(feedback.comment ? ['', `«${feedback.comment}»`] : []),
  ].join('\n')
  if ((await send(env, coachId, text, 'Открыть')) === 'error') await release(env, key)
}

function reminderText(plan) {
  const items = plan.items.slice(0, 15).map((i) => {
    const goal = [`${i.sets || 1}${i.reps ? ` × ${i.reps}` : ' подх.'}`, i.weight && `${i.weight} кг`].filter(Boolean).join(' · ')
    return `• ${i.name} — ${goal}`
  })
  if (plan.items.length > 15) items.push(`и ещё ${plan.items.length - 15}`)
  return ['Сегодня тренировка 💪', '', ...items, ...(plan.note ? ['', plan.note] : [])].join('\n')
}

/** По расписанию (wrangler.toml, раз в 15 минут): кому сегодня назначена тренировка и пора напомнить */
export async function sendReminders(env, now = Date.now()) {
  const { results: people } = await env.DB.prepare(
    'SELECT n.tg_id AS tgId, n.hour, n.tz, m.coach_id AS coachId, m.client_id AS clientId FROM notify n JOIN members m ON m.tg_id = n.tg_id WHERE n.enabled = 1',
  ).all()
  const zones = new Map()
  const due = []
  for (const p of people) {
    if (!zones.has(p.tz)) zones.set(p.tz, localTime(p.tz, now))
    const t = zones.get(p.tz)
    if (t.hour < p.hour || t.hour >= LAST_HOUR) continue
    due.push({ tgId: p.tgId, coachId: p.coachId, id: `${p.clientId}_${t.date}`, key: `day:${p.tgId}:${t.date}` })
  }
  if (due.length) {
    // Начатую или завершённую тренировку не напоминаем
    const { results } = await env.DB.prepare(
      `SELECT j.value->>'tgId' AS tgId, j.value->>'key' AS key, r.data FROM json_each(?1) AS j
       JOIN records r ON r.coach_id = j.value->>'coachId' AND r.store = 'plans' AND r.id = j.value->>'id' AND r.deleted = 0
       WHERE NOT EXISTS (SELECT 1 FROM notices x WHERE x.key = j.value->>'key')
         AND NOT EXISTS (SELECT 1 FROM records d WHERE d.coach_id = r.coach_id AND d.store IN ('workouts', 'feedback') AND d.id = r.id AND d.deleted = 0)
       LIMIT ${PER_RUN}`,
    )
      .bind(JSON.stringify(due))
      .all()
    for (const r of results) {
      const plan = JSON.parse(r.data)
      if (!plan.items?.length || !(await claim(env, r.key))) continue
      const sent = await send(env, r.tgId, reminderText(plan), 'Открыть тренировку')
      if (sent === 'error') await release(env, r.key) // попробуем через 15 минут
      // Бота заблокировали: выключаем, в приложении можно включить снова
      if (sent === 'denied') await env.DB.prepare('UPDATE notify SET enabled = 0 WHERE tg_id = ?').bind(r.tgId).run()
    }
  }
  await env.DB.prepare('DELETE FROM notices WHERE at < ?').bind(now - KEEP_DAYS * 86400_000).run()
}
