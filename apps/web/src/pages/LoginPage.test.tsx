import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { LoginPage } from './LoginPage';

const renderAt = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <LoginPage />
    </MemoryRouter>,
  );

describe('LoginPage', () => {
  it('links "Continue with Google" to /auth/google', () => {
    renderAt('/login');
    expect(screen.getByRole('link', { name: /continue with google/i })).toHaveAttribute(
      'href',
      '/auth/google',
    );
  });

  it('shows the tagline and the new-account note', () => {
    renderAt('/login');
    expect(screen.getByText('Learn something new, one topic at a time.')).toBeInTheDocument();
    expect(screen.getByText('New accounts start as students.')).toBeInTheDocument();
  });

  it('explains a cancelled or failed sign-in', () => {
    renderAt('/login?error=access_denied');
    expect(screen.getByRole('alert')).toHaveTextContent(/sign-in was cancelled/i);
  });
});
