export { TaskBoard } from '@/modules/linear-tasks/TaskBoard';
export { default as NextTaskBanner } from '@/modules/linear-tasks/NextTaskBanner';
export {
  LinearTasksProvider,
  useLinearTasks,
} from '@/modules/linear-tasks/context/LinearTasksContext';
export {
  TasksSettingsProvider,
  useTasksSettings,
} from '@/modules/linear-tasks/context/TasksSettingsContext';
export { useLinearProjectSync } from '@/modules/linear-tasks/hooks';
export { useLinearOAuthConnect } from '@/modules/linear-tasks/hooks/useLinearOAuthConnect';
export { LinearConnectPanel } from '@/modules/linear-tasks/LinearConnectPanel';
export { taskProviders } from '@/modules/linear-tasks/taskProviders';
export type { TaskProviderDefinition } from '@/modules/linear-tasks/taskProviders';
