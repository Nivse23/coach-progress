// Самообновление: Telegram может долго держать в памяти старую страницу.
// Сверяем свою версию с той, что лежит на сайте.
import { useEffect, useState } from 'react'

const ASSET = /assets\/index-[\w-]+\.js/
const KEY = 'cp-updated-to'
const own = [...document.scripts].map((s) => ASSET.exec(s.src)?.[0]).find(Boolean)

/** Имя новой версии, если на сайте лежит не та, что запущена */
async function newVersion(): Promise<string | undefined> {
  if (!own) return // разработка на компьютере
  try {
    const res = await fetch(`${location.pathname}?v=${Date.now()}`, { cache: 'no-store' })
    const latest = res.ok ? ASSET.exec(await res.text())?.[0] : undefined
    return latest !== own ? latest : undefined
  } catch {
    return // нет связи — работаем на том, что есть
  }
}

function reload() {
  const url = new URL(location.href) // данные входа Telegram лежат после # и сохраняются
  url.searchParams.set('v', String(Date.now()))
  location.replace(url)
}

/** При запуске: если версия устарела — сразу открываем новую (не больше одной попытки на версию) */
export async function updateOnStart() {
  const v = await newVersion()
  if (!v) return
  try {
    if (sessionStorage.getItem(KEY) === v) return
    sessionStorage.setItem(KEY, v)
  } catch {
    return
  }
  reload()
}

/** Пока приложение открыто, сами не перезагружаем — вдруг что-то вводят, а предлагаем кнопкой */
export function UpdateBanner() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState === 'visible' && (await newVersion())) setReady(true)
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  if (!ready) return null
  return (
    <button className="update-banner" onClick={reload}>
      Вышла новая версия · Обновить
    </button>
  )
}
