import type { Technique } from './types'
import { UPPER } from './upper'
import { ARMS } from './arms'
import { LEGS } from './legs'
import { CORE } from './core'
import { VIDEO } from './videos'

export type { Technique }

/** Техника по точному названию упражнения из каталога */
export const TECHNIQUE: Record<string, Technique> = { ...UPPER, ...ARMS, ...LEGS, ...CORE }

export const hasTechnique = (name: string) => name in TECHNIQUE

/** Адрес видео; у своих упражнений тренера видео нет */
export const videoUrl = (name: string): string | undefined =>
  VIDEO[name] && `${import.meta.env.BASE_URL}technique/${VIDEO[name]}.mp4`
