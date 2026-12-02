export type Language = 'en' | 'zh-CN'
let language: Language = 'en'

export function setLanguage(value: Language) {
  language = value
}

export const t = (en: string, cn: string) => (language === 'zh-CN' ? cn : en)
export const compact = (value?: number | null) =>
  value == null
    ? '—'
    : new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
export const full = (value?: number | null) =>
  value == null ? '—' : new Intl.NumberFormat(language).format(value)
export const absolute = (seconds: number) =>
  new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(seconds * 1000)

export function duration(minutes?: number | null) {
  if (!minutes) return t('Limit', '限额')
  if (minutes % 1440 === 0) return `${minutes / 1440}${t('d', '天')}`
  if (minutes % 60 === 0) return `${minutes / 60}${t('h', '小时')}`
  return `${minutes}${t('m', '分钟')}`
}

export function countdown(seconds: number, now: number) {
  const minutes = Math.ceil((seconds * 1000 - now) / 60000)
  if (minutes <= 0) return t('Refresh to check', '刷新后查看')
  if (minutes >= 1440)
    return [
      duration(Math.floor(minutes / 1440) * 1440),
      Math.floor((minutes % 1440) / 60) ? duration(Math.floor((minutes % 1440) / 60) * 60) : '',
    ]
      .filter(Boolean)
      .join(' ')
  if (minutes >= 60)
    return [duration(Math.floor(minutes / 60) * 60), minutes % 60 ? `${minutes % 60}${t('m', '分钟')}` : '']
      .filter(Boolean)
      .join(' ')
  return `${minutes}${t('m', '分钟')}`
}

export function age(date: Date, now: number) {
  const elapsed = Math.max(0, Math.floor((now - date.valueOf()) / 60000))
  if (elapsed < 1) return t('Just now', '刚刚')
  const [number, unit] =
    elapsed < 60
      ? ([elapsed, 'minute'] as const)
      : elapsed < 1440
        ? ([Math.floor(elapsed / 60), 'hour'] as const)
        : ([Math.floor(elapsed / 1440), 'day'] as const)
  return new Intl.RelativeTimeFormat(language, { style: 'short' }).format(-number, unit)
}
