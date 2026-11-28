import type { CompletionResultDto, RewardsDto } from '@coursegen/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../../auth/AuthProvider';
import { makeUser, stubApi } from '../../test/fakeApi';
import { CelebrationPage } from './CelebrationPage';

const COURSE_ID = '00000000-0000-4000-8000-000000000001';
const FIRST_STEPS = { id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true };
const EXPLORER = { id: 'explorer', name: 'Explorer', icon: '🏅', threshold: 5, earned: false, remaining: 4 };

const REWARDS: RewardsDto = { stars: 8, completedCourses: 1, badges: [FIRST_STEPS], nextBadge: EXPLORER };

const RESULT: CompletionResultDto = {
  topicId: '00000000-0000-4000-8000-0000000000a1',
  starsEarned: 4,
  courseCompleted: true,
  totalStars: 8,
  newBadges: [FIRST_STEPS],
};

function renderPage(state?: unknown) {
  stubApi({
    'GET /api/me': { status: 200, body: makeUser({ role: 'student' }) },
    'GET /api/me/rewards': { status: 200, body: REWARDS },
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname: `/learn/courses/${COURSE_ID}/celebrate`, state }]}>
        <AuthProvider>
          <Routes>
            <Route path="/learn/courses/:id/celebrate" element={<CelebrationPage />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CelebrationPage', () => {
  it('celebrates with the result from the router state', async () => {
    renderPage({ result: RESULT, courseTitle: 'Pasta basics' });
    expect(screen.getByRole('heading', { name: 'Course completed!' })).toBeInTheDocument();
    expect(screen.getByText('⭐⭐⭐')).toBeInTheDocument();
    expect(screen.getByText('Pasta basics')).toBeInTheDocument();
    expect(screen.getByText('+4 ⭐')).toBeInTheDocument();
    expect(screen.getByText('Total: 8 stars')).toBeInTheDocument();
    expect(screen.getByText('🌱 First Steps')).toBeInTheDocument();
    expect(await screen.findByText('4 more courses to earn 🏅 Explorer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find my next course' })).toHaveAttribute('href', '/learn');
    expect(screen.getByRole('link', { name: 'Back to course' })).toHaveAttribute('href', `/learn/courses/${COURSE_ID}`);
  });

  it('shows the rewards summary only after a reload', async () => {
    renderPage();
    expect(await screen.findByText('Total: 8 stars')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Course completed!' })).not.toBeInTheDocument();
    expect(screen.queryByText('+4 ⭐')).not.toBeInTheDocument();
    expect(screen.getByText('🌱 First Steps')).toBeInTheDocument();
    expect(screen.getByText('4 more courses to earn 🏅 Explorer')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find my next course' })).toBeInTheDocument();
  });
});
