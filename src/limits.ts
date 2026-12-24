// Допустимые числа и даты: опечатка вроде «705 кг» испортит график.
// Для ученика те же границы проверяет сервер (worker/src/cloud.js)
import { today } from './db'

export const WEIGHT = { min: 20, max: 400 }
export const MEASURE = { min: 5, max: 300 }

/** «72,5» → 72.5; не число — NaN */
export const toNumber = (s: string) => (/^\d+([.,]\d+)?$/.test(s.trim()) ? Number(s.trim().replace(',', '.')) : NaN)
export const within = (n: number, r: { min: number; max: number }) => n >= r.min && n <= r.max

export const dateError = (date: string) => (!date ? 'Выберите дату' : date > today() ? 'Эта дата ещё не наступила' : '')
