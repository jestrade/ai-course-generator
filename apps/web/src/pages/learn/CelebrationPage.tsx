import type { CompletionResultDto } from '@coursegen/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getRewards } from '../../api/endpoints';
import { qk } from '../../api/queryKeys';
import './learn.css';

interface CelebrationState {
  result: CompletionResultDto;
  courseTitle: string;
}

export function CelebrationPage() {
  const { id = '' } = useParams();
  const state = useLocation().state as CelebrationState | null;
  const rewards = useQuery({ queryKey: qk.rewards, queryFn: getRewards }).data;

  const result = state?.result;
  const totalStars = result?.totalStars ?? rewards?.stars;
  const badges = result ? result.newBadges : (rewards?.badges.filter((badge) => badge.earned) ?? []);
  const next = rewards?.nextBadge;

  return (
    <div className="page celebrate">
      {result ? (
        <>
          <p className="celebrate__stars">
            ⭐⭐⭐
          </p>
          <h1>Course completed!</h1>
          <p className="celebrate__course">{state.courseTitle}</p>
          <p className="celebrate__earned">+{result.starsEarned} ⭐</p>
        </>
      ) : (
        <h1>Your rewards</h1>
      )}

      {totalStars !== undefined && <p className="celebrate__total">Total: {totalStars} stars</p>}

      {badges.length > 0 && (
        <ul className="celebrate__badges" aria-label={result ? 'New badges' : 'Badges'}>
          {badges.map((badge) => (
            <li key={badge.id} className="card celebrate__badge">
              {badge.icon} {badge.name}
            </li>
          ))}
        </ul>
      )}

      {next && (
        <p className="celebrate__next">
          {next.remaining} more {next.remaining === 1 ? 'course' : 'courses'} to earn {next.icon} {next.name}
        </p>
      )}

      <div className="celebrate__actions">
        <Link to="/learn" className="btn">
          Find my next course
        </Link>
        <Link to={`/learn/courses/${id}`} className="btn btn-secondary">
          Back to course
        </Link>
      </div>
    </div>
  );
}
