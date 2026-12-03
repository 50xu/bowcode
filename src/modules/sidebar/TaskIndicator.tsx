import { Link2 } from 'lucide-react';
import { cn } from '@/shared/utils';
type Props = { status?: 'linked' | 'unlinked'; teamKey?: string; size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string; showLabel?: boolean };
/** Used by SidebarProjectItem to show whether a project has a Linear team link. */
export default function TaskIndicator({ status = 'unlinked', teamKey, className = '', showLabel = false }: Props) { if (status === 'unlinked') return null; return <span className={cn('inline-flex items-center gap-1 rounded bg-blue-50 px-1 text-xs text-blue-700',className)} title={`Linked to Linear ${teamKey ?? ''}`}><Link2 className="h-3 w-3" />{showLabel && (teamKey ?? 'Linear')}</span>; }
