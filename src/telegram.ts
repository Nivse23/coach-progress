// Тонкая обёртка над Telegram WebApp SDK.
// Вне Telegram (в обычном браузере) все вызовы просто ничего не делают.

interface TgWebApp {
  ready(): void
  expand(): void
  colorScheme?: 'light' | 'dark'
  initData?: string // подписанная Telegram строка — по ней сервер проверяет, кто вы
  initDataUnsafe?: { user?: { id: number; first_name?: string; allows_write_to_pm?: boolean }; start_param?: string }
  openTelegramLink?(url: string): void
  isVersionAtLeast?(v: string): boolean
  requestWriteAccess?(cb: (ok: boolean) => void): void
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void }
  HapticFeedback?: { impactOccurred(s: 'light' | 'medium'): void; notificationOccurred(t: 'success' | 'error'): void }
  showConfirm?(text: string, cb: (ok: boolean) => void): void
  setHeaderColor?(color: string): void
  setBackgroundColor?(color: string): void
  setBottomBarColor?(color: string): void
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

export const tg: TgWebApp | undefined = window.Telegram?.WebApp
// SDK загружен всегда, но initData есть только внутри Telegram
export const insideTelegram = !!tg?.initDataUnsafe?.user

/** Код из ссылки-приглашения t.me/<бот>?startapp=<код> */
export const startParam = (): string | undefined =>
  tg?.initDataUnsafe?.start_param || new URLSearchParams(location.search).get('tgWebAppStartParam') || undefined

export function initTelegram() {
  tg?.ready()
  tg?.expand()
  // Приложение всегда в тёмной теме Coach Progress — красим шапку и фон Telegram под неё
  try {
    tg?.setHeaderColor?.('#101214')
    tg?.setBackgroundColor?.('#101214')
    tg?.setBottomBarColor?.('#101214')
  } catch {
    /* старые версии Telegram не поддерживают */
  }
}

export function haptic(kind: 'light' | 'success' | 'error' = 'light') {
  if (!insideTelegram) return
  if (kind === 'light') tg?.HapticFeedback?.impactOccurred('light')
  else tg?.HapticFeedback?.notificationOccurred(kind)
}

export function confirmAsk(text: string): Promise<boolean> {
  if (insideTelegram && tg?.showConfirm) return new Promise((r) => tg!.showConfirm!(text, r))
  return Promise.resolve(window.confirm(text))
}

/** Просит разрешить боту писать. Старый Telegram так не умеет — тогда true, а возможность проверит сервер */
export function askWriteAccess(): Promise<boolean> {
  if (tg?.initDataUnsafe?.user?.allows_write_to_pm || !tg?.isVersionAtLeast?.('6.9') || !tg.requestWriteAccess)
    return Promise.resolve(true)
  return new Promise((resolve) => {
    try {
      tg!.requestWriteAccess!(resolve)
    } catch {
      resolve(true)
    }
  })
}

// Кто сейчас ждёт «Назад»: срабатывает только верхний (карточка поверх экрана)
const backStack: (() => void)[] = []
const runBack = () => backStack.at(-1)?.()

/** Показывает системную кнопку «Назад» Telegram (или прячет, если onBack = null). */
export function setBackButton(onBack: (() => void) | null): () => void {
  if (!insideTelegram || !tg) return () => {}
  if (!onBack) {
    if (!backStack.length) tg.BackButton.hide()
    return () => {}
  }
  const app = tg
  if (!backStack.length) app.BackButton.onClick(runBack)
  backStack.push(onBack)
  app.BackButton.show()
  return () => {
    const i = backStack.lastIndexOf(onBack)
    if (i >= 0) backStack.splice(i, 1)
    if (backStack.length) return
    app.BackButton.offClick(runBack)
    app.BackButton.hide()
  }
}
