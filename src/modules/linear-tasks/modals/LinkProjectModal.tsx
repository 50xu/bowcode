import { useEffect, useState } from 'react';
import { Button, Select } from '@/shared/ui';
import { useTranslation } from 'react-i18next';
import { api, readApiJson, formatApiError } from '@/shared/api';
import type { LinearProjectSummary, LinearTeam } from '@/shared/types';

type Props = {
  projectId: string;
  onClose: () => void;
  onLinked: () => Promise<void>;
};

/** Used by TaskBoard to link the workspace project to a Linear team and optional project. */
export default function LinkProjectModal({
  projectId,
  onClose,
  onLinked,
}: Props) {
  const { t } = useTranslation('tasks');
  // Teams are fetched when the link dialog opens.
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  // Projects depend on the selected team and are optional.
  const [projects, setProjects] = useState<LinearProjectSummary[]>([]);
  // The team selection is required to save a link.
  const [teamId, setTeamId] = useState('');
  // An empty project selection links all issues in the team.
  const [linearProjectId, setLinearProjectId] = useState('');
  // Server errors remain visible without closing the dialog.
  const [error, setError] = useState('');
  useEffect(() => {
    void api.linear
      .teams()
      .then((response) => readApiJson<LinearTeam[]>(response))
      .then(setTeams)
      .catch((caught) => {
        setError(formatApiError(caught));
      });
  }, []);
  useEffect(() => {
    if (!teamId) {
      setProjects([]);
      return;
    }
    void api.linear
      .projects(teamId)
      .then((response) => readApiJson<LinearProjectSummary[]>(response))
      .then(setProjects)
      .catch((caught) => setError(formatApiError(caught)));
  }, [teamId]);
  async function save() {
    try {
      await readApiJson(
        await api.linear.saveLink(
          projectId,
          teamId,
          linearProjectId || undefined,
        ),
      );
      await onLinked();
      onClose();
    } catch (caught) {
      setError(formatApiError(caught));
    }
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('link.title')}
      className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
        <h2 className="text-lg font-semibold">{t('link.title')}</h2>
        <label className="block text-sm">
          {t('link.team')}
          <Select
            className="mt-1"
            value={teamId}
            onChange={(event) => {
              setTeamId(event.target.value);
              setLinearProjectId('');
            }}
          >
            <option value="">{t('link.selectTeam')}</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="block text-sm">
          {t('link.project')}
          <Select
            className="mt-1"
            value={linearProjectId}
            onChange={(event) => setLinearProjectId(event.target.value)}
          >
            <option value="">{t('link.allTeamIssues')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button size="sm" disabled={!teamId} onClick={() => void save()}>
            {t('link.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}
