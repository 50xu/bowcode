import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Used by task board controls to keep Linear priority ordering consistent. */
export const PRIORITIES = [1, 2, 3, 4, 0] as const;
/** Used by the board sort and next-task selection: urgent first, none last. */
export function priorityOrder(priority: number) {
  return priority === 0 ? 5 : priority;
}
/** Used by task cards, rows, and detail to show Linear's priority symbol. */
export function PriorityIcon({ priority }: { priority: number }) {
  const { t } = useTranslation('tasks');
  const label = t(`priority.${priority}`);
  if (priority === 1)
    return <AlertTriangle className="size-4 fill-current text-destructive" aria-label={label} />;
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-flex h-4 w-4 items-end gap-0.5 text-muted-foreground"
    >
      {[0, 1, 2, 3].map((bar) => (
        <span
          key={bar}
          className={`w-0.5 rounded-sm ${priority && bar < 5 - priority ? 'bg-current' : 'bg-muted-foreground/30'}`}
          style={{ height: `${5 + bar * 3}px` }}
        />
      ))}
    </span>
  );
}
