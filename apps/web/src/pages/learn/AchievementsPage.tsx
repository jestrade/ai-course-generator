import { useQuery } from '@tanstack/react-query';
import { getRewards } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import { ProgressBar } from '../../components/ProgressBar';
import './learn.css';

const courses = (count: number) => `${count} ${count === 1 ? 'course' : 'courses'}`;

export function AchievementsPage() {
  const rewards = useQuery({ queryKey: qk.rewards, queryFn: getRewards });

  if (rewards.isError) {
    return (
      <div className="page">
        <h1>Achievements</h1>
        <p className="alert" role="alert">
          {messageFor(rewards.error)}
        </p>
      </div>
    );
  }
  if (!rewards.data) {
    return (
      <div className="page">
        <h1>Achievements</h1>
        <p>Loading…</p>
      </div>
    );
  }

  const { stars, completedCourses, badges, nextBadge } = rewards.data;

  return (
    <div className="page achievements">
      <h1>Achievements</h1>
      <div className="achievements__totals">
        <p className="card achievements__total">⭐ {stars} stars</p>
        <p className="card achievements__total">🎓 {completedCourses} {completedCourses === 1 ? 'course' : 'courses'} completed</p>
      </div>

      {nextBadge ? (
        <section className="card achievements__next">
          <p className="achievements__next-text">
            Next: {nextBadge.name} — {nextBadge.remaining} more {nextBadge.remaining === 1 ? 'course' : 'courses'}
          </p>
          <ProgressBar
            percent={(completedCourses / nextBadge.threshold) * 100}
            label={`Progress to ${nextBadge.name}`}
          />
        </section>
      ) : (
        <p className="card achievements__next">You've earned every badge!</p>
      )}

      <ul className="achievements__badges" aria-label="Badges">
        {badges.map((badge) => (
          <li
            key={badge.id}
            className={`card badge-card${badge.earned ? '' : ' badge-card--locked'}`}
            aria-label={`${badge.name}, ${badge.earned ? 'earned' : 'not earned yet'}`}
          >
            <span className="badge-card__icon" aria-hidden="true">
              {badge.icon}
            </span>
            <span className="badge-card__name">{badge.name}</span>
            <span className="badge-card__threshold">{courses(badge.threshold)}</span>
            {!badge.earned && (
              <span className="badge-card__lock" aria-hidden="true">
                🔒
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
