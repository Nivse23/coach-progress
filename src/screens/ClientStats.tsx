// Четыре главные цифры ученика: вес, изменение, рост, цель
import type { Client, WeightEntry } from '../types'

export default function ClientStats({ client, weights }: { client: Client; weights: WeightEntry[] }) {
  const current = weights.at(-1)?.weightKg
  const start = weights[0]?.weightKg
  const diff = current !== undefined && start !== undefined ? +(current - start).toFixed(1) : undefined
  const target = client.targetWeightKg
  // Сколько осталось до целевого веса (по модулю: цель может быть и сбросить, и набрать)
  const toGo = current !== undefined && target !== undefined ? +Math.abs(target - current).toFixed(1) : undefined

  return (
    <div className="stats">
      <div className="stat">
        <b className="num accent">{current ?? '—'}</b>
        <span>вес, кг</span>
      </div>
      <div className="stat">
        <b className={'num ' + (diff ? (diff < 0 ? 'down' : 'up') : '')}>
          {diff === undefined ? '—' : diff > 0 ? `+${diff}` : diff}
        </b>
        <span>с начала</span>
      </div>
      <div className="stat">
        <b className="num">{client.heightCm ?? '—'}</b>
        <span>рост, см</span>
      </div>
      <div className="stat">
        <b className="num">{target ?? '—'}</b>
        <span>{toGo === undefined ? 'цель, кг' : toGo === 0 ? 'цель достигнута' : `цель · ещё ${toGo}`}</span>
      </div>
    </div>
  )
}
