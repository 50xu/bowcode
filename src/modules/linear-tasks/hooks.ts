import { useEffect } from "react";
import type { Project } from "@/shared/types";
import { useLinearTasks } from "@/modules/linear-tasks/context/LinearTasksContext";

/** Used by project-workspace to keep the task provider on the selected project. */
export function useLinearProjectSync(project: Project | null) {
  const { setCurrentProject } = useLinearTasks();
  useEffect(
    () => setCurrentProject(project),
    [project?.projectId, setCurrentProject],
  );
}
