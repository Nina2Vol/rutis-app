import { Checkbox } from '@/components/ui/checkbox'
import { useGardenSave } from '../lib/use-garden-save'

export default function TaskCheckbox({ onSave, disabled, ...props }) {
  const { pending, save } = useGardenSave()
  return (
    <Checkbox
      {...props}
      disabled={disabled || pending}
      aria-busy={pending}
      onCheckedChange={checked => save(checked, () => onSave(checked))}
    />
  )
}
