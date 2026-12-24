import { useEffect, useRef } from 'react'
import { setBackButton } from './telegram'

/** Пока панель открыта, системная кнопка «Назад» закрывает именно её */
export function useBack(onBack: () => void) {
  const cb = useRef(onBack)
  cb.current = onBack
  useEffect(() => setBackButton(() => cb.current()), [])
}
