import * as React from "react"
import { cva } from "class-variance-authority";
import { cn } from "cn"
import { Slot } from "radix-ui"

// Бейджи и статусы по DESIGN.md.
//   default — коралловый бейдж просрочки («вчера», «просрочено»), радиус 10, 11 SemiBold;
//   light   — счётчик на --light;
//   happy | sad | sick | harvest — статус растения: фон цвета статуса 18 %, точка и текст цветом статуса.
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden font-semibold whitespace-nowrap [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "rounded-[10px] bg-primary px-2 py-[3px] text-[11px] text-primary-foreground",
        light: "rounded-[10px] bg-(--light) px-2 py-[3px] text-[11px] text-(--on-light)",
        happy: "rounded-[12px] bg-(--green)/18 px-2.5 py-1 text-xs text-(--green)",
        sad: "rounded-[12px] bg-(--yellow)/18 px-2.5 py-1 text-xs text-(--yellow)",
        sick: "rounded-[12px] bg-primary/18 px-2.5 py-1 text-xs text-primary",
        harvest: "rounded-[12px] bg-(--light)/18 px-2.5 py-1 text-xs text-(--light)",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
