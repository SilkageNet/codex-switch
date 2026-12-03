import { compact, t } from './format'
import type { weeklyUsage } from './usage'

export function renderWeeklyCard(report: ReturnType<typeof weeklyUsage>, language: string) {
  if (!report.covered) return undefined
  const canvas = document.createElement('canvas')
  canvas.width = 720
  canvas.height = 420
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined

  ctx.fillStyle = '#171d26'
  ctx.fillRect(0, 0, 720, 420)
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#aab6c8'
  ctx.font = '500 25px system-ui'
  ctx.fillText(t('Last 7 days', '近 7 天'), 42, 33)
  ctx.textAlign = 'right'
  ctx.fillText(t(`${report.covered}/7 days recorded · UTC`, `已记录 ${report.covered}/7 天 · UTC`), 678, 33)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#f0f3f9'
  ctx.font = '700 75px system-ui'
  ctx.fillText(compact(report.total), 40, 75)
  ctx.fillStyle = '#aab6c8'
  ctx.font = '500 24px system-ui'
  ctx.fillText(t('Tokens recorded', '已记录 Token'), 43, 164)
  ctx.textAlign = 'right'
  ctx.fillText(t(`Daily peak ${compact(report.peak)}`, `单日峰值 ${compact(report.peak)}`), 678, 164)

  const baseline = 340
  const width = 64
  const label = new Intl.DateTimeFormat(language, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
  ctx.textAlign = 'center'
  report.days.forEach(({ day, tokens }, index) => {
    const x = 48 + index * 93
    if (tokens != null) {
      const height = Math.max(4, Math.round((tokens / Math.max(1, report.peak)) * 132))
      ctx.fillStyle = tokens === report.peak ? '#a0bdec' : '#627fa6'
      ctx.beginPath()
      ctx.roundRect(x, baseline - height, width, height, [5, 5, 0, 0])
      ctx.fill()
    } else {
      ctx.fillStyle = '#394658'
      ctx.fillRect(x, baseline - 1, width, 1)
    }
    ctx.fillStyle = '#aab6c8'
    ctx.font = '500 21px system-ui'
    ctx.fillText(label.format(new Date(`${day}T00:00:00Z`)), x + width / 2, 360)
  })
  return canvas.toDataURL('image/png')
}

export function WeeklyReport({ image, total, covered }: { image?: string; total: number; covered: number }) {
  return (
    <div className="weekly-report">
      {image ? (
        <img src={image} alt={t(
          `Last 7 days in UTC. ${compact(total)} tokens across ${covered} recorded days.`,
          `近 7 天 UTC 用量。已记录 ${covered} 天，共 ${compact(total)} Token。`,
        )} />
      ) : <p className="usage-empty">{t('No daily usage data', '暂无每日用量')}</p>}
    </div>
  )
}
