import type { RewardsDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../auth/AuthProvider';
import { makeUser, stubApi } from '../../test/fakeApi';
import { AchievementsPage } from './AchievementsPage';

const FIRST_STEPS = { id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true };
const EXPLORER = { id: 'explorer', name: 'Explorer', icon: '🏅', threshold: 5, earned: false };

const REWARDS: RewardsDto = {
  stars: 8,
  completedCourses: 1,
  badges: [FIRST_STEPS, EXPLORER],
  nextBadge: { ...EXPLORER, remaining: 4 },
};

function renderPage(rewards: RewardsDto | { status: number; body: unknown } = REWARDS) {
  const response = 'status' in rewards ? rewards : { status: 200, body: rewards };
  stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    'GET /api/me/rewards': response,
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>
          <AchievementsPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AchievementsPage', () => {
  it('shows the totals', async () => {
    renderPage();
    expect(await screen.findByText('⭐ 8 stars')).toBeInTheDocument();
    expect(screen.getByText('🎓 1 course completed')).toBeInTheDocument();
  });

  it('renders earned and unearned badges differently', async () => {
    renderPage();
    const earned = await screen.findByLabelText('First Steps, earned');
    expect(earned).toHaveTextContent('1 course');
    expect(earned).not.toHaveTextContent('🔒');
    const locked = screen.getByLabelText('Explorer, not earned yet');
    expect(locked).toHaveTextContent('5 courses');
    expect(locked).toHaveTextContent('🔒');
    expect(locked).toHaveClass('badge-card--locked');
    expect(earned).not.toHaveClass('badge-card--locked');
  });

  it('shows the next badge with a progress bar', async () => {
    renderPage();
    expect(await screen.findByText('Next: Explorer — 4 more courses')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
  });

  it('uses the singular for one remaining course', async () => {
    renderPage({ ...REWARDS, nextBadge: { ...EXPLORER, remaining: 1 } });
    expect(await screen.findByText('Next: Explorer — 1 more course')).toBeInTheDocument();
  });

  it('congratulates the learner when every badge is earned', async () => {
    renderPage({
      stars: 40,
      completedCourses: 5,
      badges: [FIRST_STEPS, { ...EXPLORER, earned: true }],
      nextBadge: null,
    });
    expect(await screen.findByText("You've earned every badge!")).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('shows a friendly error when rewards fail to load', async () => {
    renderPage({ status: 500, body: {} });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
