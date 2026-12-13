import * as React from "react"
import { cn } from "cn"

// Поле ввода по DESIGN.md: фон --surface-2, радиус 14, высота 52, текст 16 Medium.
function Input({
  className,
  type,
  ...props
}) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-13 w-full min-w-0 rounded-[14px] border-0 bg-input px-[14px] text-base font-medium outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-(--placeholder) disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 [color-scheme:dark]",
        "focus-visible:ring-2 focus-visible:ring-ring",
        "aria-invalid:ring-2 aria-invalid:ring-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
