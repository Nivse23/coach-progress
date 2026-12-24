// Список назначенных упражнений: сколько подходов, повторов и с каким весом
import { fmtTarget } from '../plans'
import type { Plan } from '../types'
import { TechniqueButton } from './TechniqueCard'

export default function PlanItems({ plan }: { plan: Plan }) {
  return (
    <>
      {plan.note && <p className="plan-note pre">{plan.note}</p>}
      <ul className="ex-list st-workout">
        {plan.items.map((i) => (
          <li key={i.id}>
            <div className="grow">
              <div>{i.name}</div>
              <div className="plan-target">{fmtTarget(i)}</div>
              {i.note && <div className="muted small pre">{i.note}</div>}
            </div>
            <TechniqueButton name={i.name} />
          </li>
        ))}
      </ul>
    </>
  )
}
