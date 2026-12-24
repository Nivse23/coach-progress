// Итог тренировки для тренера: сколько сделано из назначенного и как ученик её оценил
import { RATINGS } from '../plans'
import type { Feedback, Plan, WorkoutExercise } from '../types'
import { countDone } from '../workoutStats'
import { mergePlan } from './StudentDay'

export default function FeedbackLine({ plan, exercises, feedback }: { plan?: Plan; exercises: WorkoutExercise[]; feedback?: Feedback }) {
  if (!feedback && !exercises.length) return null
  const { done, total } = countDone(mergePlan(plan, exercises))
  return (
    <div className="fb">
      {feedback && <span className="fb-ic">{RATINGS[feedback.rating].icon}</span>}
      <div className="grow">
        <b>
          {feedback ? `${RATINGS[feedback.rating].label} · ` : ''}сделано {done} из {total} подх.
        </b>
        {feedback?.comment && <div className="muted small pre">{feedback.comment}</div>}
        {!feedback && <div className="muted small">Ученик пока не поставил оценку</div>}
      </div>
    </div>
  )
}
