import type { Level } from '@coursegen/shared';

export const LEVELS: Record<Level, { icon: string; label: string }> = {
  beginner: { icon: '🌱', label: 'Beginner' },
  intermediate: { icon: '🌿', label: 'Intermediate' },
  advanced: { icon: '🌳', label: 'Advanced' },
};

export function LevelBadge({ level }: { level: Level }) {
  const { icon, label } = LEVELS[level];
  return (
    <span className="ui-level">
      <span aria-hidden="true">{icon}</span> {label}
    </span>
  );
}
