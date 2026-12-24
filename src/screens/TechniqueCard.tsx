// Карточка техники: видео с двумя ракурсами, мышцы, шаги и частые ошибки
import { useEffect, useRef, useState } from 'react'
import { hasTechnique, TECHNIQUE, videoUrl } from '../technique'
import { setBackButton } from '../telegram'

function TechniqueVideo({ url }: { url: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [view, setView] = useState(0)
  const [views, setViews] = useState(2)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  // muted через свойство: иначе iOS не разрешает автозапуск
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.muted = true
    v.play().catch(() => {})
  }, [])

  return (
    <>
      <div className="tech-video">
        {state !== 'error' && (
          <video
            ref={ref}
            src={url}
            muted
            loop
            autoPlay
            playsInline
            preload="auto"
            style={{ transform: `translateX(${view ? -50 : 0}%)` }}
            onLoadedMetadata={(e) => setViews(e.currentTarget.videoWidth > e.currentTarget.videoHeight * 1.5 ? 2 : 1)}
            onLoadedData={() => setState('ready')}
            onError={() => setState('error')}
          />
        )}
        {state === 'loading' && <div className="tech-note">Загрузка видео…</div>}
        {state === 'error' && <div className="tech-note">Видео не загрузилось. Проверьте интернет.</div>}
      </div>
      {views === 2 && state !== 'error' && (
        <div className="segmented">
          {[0, 1].map((i) => (
            <button key={i} className={view === i ? 'active' : ''} onClick={() => setView(i)}>
              Ракурс {i + 1}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

const Block = ({ title, items, bad }: { title: string; items: string[]; bad?: boolean }) => (
  <section className="card">
    <h2>{title}</h2>
    <ul className={bad ? 'tech-list bad' : 'tech-list'}>
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ul>
  </section>
)

export default function TechniqueCard({ name, onClose }: { name: string; onClose: () => void }) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => setBackButton(() => close.current()), [])

  // Пока карточка открыта, страница под ней не прокручивается
  useEffect(() => {
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = old
    }
  }, [])

  const t = TECHNIQUE[name]
  const url = videoUrl(name)
  if (!t) return null

  return (
    <div className="sheet tech" role="dialog" aria-label={`Техника: ${name}`}>
      <div className="sheet-head">
        <div className="grow">
          <div className="eyebrow">Техника</div>
          <h2>{name}</h2>
        </div>
        <button className="btn small" onClick={onClose}>
          Закрыть
        </button>
      </div>
      {url && <TechniqueVideo url={url} />}
      <section className="card tech-info">
        <div className="tech-muscle main">
          <span className="muted small">Основные мышцы</span>
          <b>{t.primary}</b>
        </div>
        {t.secondary !== '—' && (
          <div className="tech-muscle">
            <span className="muted small">Помогают</span>
            <span>{t.secondary}</span>
          </div>
        )}
        <div>
          <span className="muted small">Оборудование</span>
          <span>{t.equipment}</span>
        </div>
      </section>
      <Block title="Исходное положение" items={t.setup} />
      <section className="card">
        <h2>Выполнение</h2>
        <ol className="tech-steps">
          {t.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </section>
      <Block title="Следите за этим" items={t.control} />
      <Block title="Частые ошибки" items={t.mistakes} bad />
    </div>
  )
}

/** Кнопка «Техника» с карточкой; для своих упражнений тренера не показывается */
export function TechniqueButton({ name, className = 'btn small' }: { name: string; className?: string }) {
  const [open, setOpen] = useState(false)
  if (!hasTechnique(name)) return null
  return (
    // Клики внутри карточки не должны срабатывать на строке списка под ней
    <span style={{ display: 'contents' }} onClick={(e) => e.stopPropagation()}>
      <button className={className} onClick={() => setOpen(true)}>
        Техника
      </button>
      {open && <TechniqueCard name={name} onClose={() => setOpen(false)} />}
    </span>
  )
}
