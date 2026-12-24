// Справочник техники упражнений: для карточек «Как выполнять» и как эталон для анимаций.
// Стандарты — общепринятые (NSCA, ACE, NASM), без экзотических вариаций.

export interface Technique {
  /** Основные работающие мышцы (подсвечиваются ярко) */
  primary: string
  /** Вторичные мышцы (подсвечиваются бледнее) */
  secondary: string
  /** Оборудование и как оно выглядит — чтобы новичок узнал его в зале */
  equipment: string
  /** Исходное положение */
  setup: string[]
  /** Выполнение по шагам */
  steps: string[]
  /** Контроль суставов: куда идут колени, локти, корпус. Это же — правила для анимации */
  control: string[]
  /** Частые ошибки */
  mistakes: string[]
}

export const t = (
  primary: string,
  secondary: string,
  equipment: string,
  setup: string[],
  steps: string[],
  control: string[],
  mistakes: string[],
): Technique => ({ primary, secondary, equipment, setup, steps, control, mistakes })
