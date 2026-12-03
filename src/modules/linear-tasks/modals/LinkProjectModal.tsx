import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, Dialog, DialogContent, DialogTitle, Select } from '@/shared/ui';
import { api, readApiJson, formatApiError } from '@/shared/api';
import type { LinearProjectSummary } from '@/shared/types';
import { useLinearTasks } from '@/modules/linear-tasks/context/LinearTasksContext';

type Props = { projectId: string; onClose: () => void; onLinked: () => Promise<void> };
/** Used by TaskBoard to link the workspace project to a Linear team and optional project. */
export default function LinkProjectModal({ projectId, onClose, onLinked }: Props) {
  const { t } = useTranslation('tasks');
  const { link, teams, teamsLoading, teamsError, loadTeams } = useLinearTasks();
  // Selection is prefilled from the existing link or sole available team.
  const [teamId, setTeamId] = useState(link?.teamId ?? '');
  const [linearProjectId, setLinearProjectId] = useState(link?.linearProjectId ?? '');
  // The project list follows the selected team.
  const [projects, setProjects] = useState<LinearProjectSummary[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  // Mutation and fetch failures remain in the dialog.
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void loadTeams();
  }, [loadTeams]);
  useEffect(() => {
    if (!teamId && teams.length === 1) setTeamId(teams[0].id);
  }, [teams, teamId]);
  useEffect(() => {
    if (!teamId) {
      setProjects([]);
      return;
    }
    let active = true;
    setProjectsLoading(true);
    void api.linear
      .projects(teamId)
      .then((response) => readApiJson<LinearProjectSummary[]>(response))
      .then((items) => {
        if (active) {
          setProjects(items);
          setError('');
        }
      })
      .catch((caught) => {
        if (active) setError(formatApiError(caught));
      })
      .finally(() => {
        if (active) setProjectsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teamId]);
  async function save() {
    setSaving(true);
    setError('');
    try {
      await readApiJson(await api.linear.saveLink(projectId, teamId, linearProjectId || undefined));
      await onLinked();
      onClose();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSaving(false);
    }
  }
  async function unlink() {
    setSaving(true);
    setError('');
    try {
      await readApiJson(await api.linear.deleteLink(projectId));
      await onLinked();
      onClose();
    } catch (caught) {
      setError(formatApiError(caught));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="left-0 top-0 h-full max-h-screen max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-none p-5 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl">
        <DialogTitle className="not-sr-only mb-4 text-lg font-semibold">
          {t('link.title')}
        </DialogTitle>
        <div className="space-y-4">
          <label className="block space-y-1 text-sm">
            {t('link.team')}
            <Select
              value={teamId}
              disabled={teamsLoading || Boolean(teamsError)}
              onChange={(event) => {
                setTeamId(event.target.value);
                setLinearProjectId('');
              }}
            >
              <option value="">
                {teamsLoading ? t('link.loadingTeams') : t('link.selectTeam')}
              </option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </label>
          {teamsLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          {teamsError && (
            <div className="flex items-center gap-2 text-sm text-destructive">
              <span role="alert">{teamsError}</span>
              <Button size="sm" variant="outline" onClick={() => void loadTeams(true)}>
                {t('link.retry')}
              </Button>
            </div>
          )}
          <label className="block space-y-1 text-sm">
            {t('link.project')}
            <Select
              value={linearProjectId}
              disabled={!teamId || projectsLoading}
              onChange={(event) => setLinearProjectId(event.target.value)}
            >
              <option value="">
                {projectsLoading ? t('link.loadingProjects') : t('link.allTeamIssues')}
              </option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} · {project.state}
                </option>
              ))}
            </Select>
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-2">
            {link ? (
              <Button
                size="sm"
                variant="destructive"
                disabled={saving}
                onClick={() => void unlink()}
              >
                {t('link.unlink')}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                disabled={!teamId || teamsLoading || saving}
                onClick={() => void save()}
              >
                {t('link.save')}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
