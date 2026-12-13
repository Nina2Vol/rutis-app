import { Dialog } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { getTaskGuide } from '../data/task-guides'

export default function TaskGuide({ cropId, taskKey, className, children }) {
  const guide = getTaskGuide(cropId, taskKey)
  if (!guide) return <span className={className}>{children}</span>

  return (
    <Dialog.Root>
      <Dialog.Trigger type="button" className={`${className} cursor-pointer rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}>
        {children}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] max-w-lg -translate-y-1/2 flex-col overflow-hidden rounded-[var(--r-hero)] bg-card shadow-lg">
          <div className="flex shrink-0 justify-end px-4 pt-3 pb-2">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary" className="h-11 px-4">Закрыть</Button>
            </Dialog.Close>
          </div>
          <div
            role="region"
            aria-label="Инструкция"
            tabIndex={0}
            className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 pt-1 pb-5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <Dialog.Title className="break-words text-xl">{guide.title}</Dialog.Title>
            <section>
              <h3 className="mb-1 font-semibold">Зачем</h3>
              <Dialog.Description>{guide.why}</Dialog.Description>
            </section>
            <GuideSection title="Когда" text={guide.when} />
            {guide.materials?.length > 0 && (
              <GuideSection title="Что понадобится" text={guide.materials.join(', ')} />
            )}
            <section>
              <h3 className="mb-1 font-semibold">Что делать</h3>
              <ol className="list-decimal space-y-2 ps-5">
                {guide.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            </section>
            <GuideSection title="Что должно получиться" text={guide.result} />
            {guide.caution && <GuideSection title="Важно" text={guide.caution} />}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function GuideSection({ title, text }) {
  return (
    <section>
      <h3 className="mb-1 font-semibold">{title}</h3>
      <p>{text}</p>
    </section>
  )
}
