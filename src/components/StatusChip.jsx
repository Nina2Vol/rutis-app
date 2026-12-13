import { Badge } from '@/components/ui/badge'
import { STATUS_LABELS } from '@/lib/care'

// Статус растения: Здоров · Хочет пить · Болеет · Урожай готов.
export default function StatusChip({ status }) {
  return (
    <Badge variant={status}>
      <span className="size-2 rounded-full bg-current" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </Badge>
  )
}
