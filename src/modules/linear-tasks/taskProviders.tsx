import type { ComponentType } from 'react';

function LinearIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M20.9 13.8a9 9 0 0 1-7.1 7.1l7.1-7.1Zm.1-3.1L10.7 21a9.1 9.1 0 0 1-2.8-1l12-12a9.1 9.1 0 0 1 1.1 2.7ZM18.4 5.5 5.5 18.4a9 9 0 0 1-1.6-2.2L16.2 3.9a9 9 0 0 1 2.2 1.6ZM13.6 3 3 13.6A9 9 0 0 1 13.6 3Z" />
    </svg>
  );
}

export type TaskProviderDefinition = {
  id: 'linear';
  name: string;
  descriptionKey: string;
  icon: ComponentType<{ className?: string }>;
  docsUrl: string;
};

/** Used by Tasks settings to render one card for each available task provider. */
export const taskProviders: TaskProviderDefinition[] = [
  {
    id: 'linear',
    name: 'Linear',
    descriptionKey: 'tasks.providerDescription',
    icon: LinearIcon,
    docsUrl: 'https://linear.app/settings/api/applications',
  },
];
