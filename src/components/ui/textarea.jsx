import * as React from "react"
import { cn } from "cn"

// Многострочное поле по DESIGN.md: как Input, высота по содержимому.
function Textarea({
  className,
  ...props
}) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-24 w-full rounded-[14px] border-0 bg-input p-[14px] text-base font-medium outline-none placeholder:text-(--placeholder) focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
