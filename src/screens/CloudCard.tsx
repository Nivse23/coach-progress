// Подключение облака у тренера и состояние синхронизации
import { useState } from 'react'
import { buildBackup, markBackupDone } from '../backup'
import { cloudAvailable, connectCloud, syncNow, useCloud } from '../cloud'
import { today } from '../db'
import { IconCloud } from '../icons'
import { deliverFile } from '../share'
import { confirmAsk, haptic } from '../telegram'

export default function CloudCard() {
  const cloud = useCloud()
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  if (!cloudAvailable()) return null

  async function connect() {
    setError('')
    const ok = await confirmAsk(
      'Подключить облако?\n\nДанные учеников, включая фото, будут храниться и на телефоне, и в вашем облаке Cloudflare. Сначала бот пришлёт свежую резервную копию.',
    )
    if (!ok) return
    try {
      setStep('Делаю резервную копию…')
      try {
        const { blob, fileName, summary } = await buildBackup()
        if (summary.records > 0) {
          const how = await deliverFile(blob, fileName, `Coach Progress · копия перед подключением облака, ${today()}`)
          if (how === 'cancelled') return
          markBackupDone()
        }
      } catch (e) {
        const go = await confirmAsk(
          `Копию отправить не удалось: ${(e as Error).message}\n\nПродолжить без неё? Данные на телефоне никуда не денутся.`,
        )
        if (!go) return
      }
      setStep('Отправляю данные…')
      await connectCloud()
      haptic('success')
    } catch (e) {
      setError((e as Error).message)
      haptic('error')
    } finally {
      setStep('')
    }
  }

  const status = cloud.busy
    ? 'Синхронизирую…'
    : cloud.error
      ? cloud.error
      : cloud.lastSync
        ? `Всё сохранено в ${new Date(cloud.lastSync).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
        : 'Подключено'

  return (
    <div className="card">
      <div className="backup-head">
        <div className="feed-ic">
          <IconCloud />
        </div>
        <div className="grow">
          <div className="title">Облако</div>
          <div className={cloud.on && cloud.error && !cloud.busy ? 'error small' : 'muted small'}>
            {cloud.on ? status : 'Не подключено'}
          </div>
        </div>
      </div>
      <p className="muted small backup-text">
        {cloud.on
          ? 'Данные сохраняются сами. Без интернета приложение тоже работает, а изменения уйдут в облако, когда появится связь.'
          : 'Нужно, чтобы ученики видели свой прогресс, а вы могли работать с любого телефона. Данные на этом телефоне останутся.'}
      </p>
      {cloud.on ? (
        <button className="btn block" disabled={cloud.busy} onClick={() => syncNow()}>
          Синхронизировать сейчас
        </button>
      ) : (
        <button className="btn primary block" disabled={!!step} onClick={connect}>
          {step || 'Подключить облако'}
        </button>
      )}
      {error && <div className="export-msg error">{error}</div>}
    </div>
  )
}
