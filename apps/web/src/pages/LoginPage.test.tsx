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

  it.each([
    ['access_denied', /sign-in was cancelled/i],
    ['account_disabled', /account has been disabled/i],
    ['email_not_verified', /verify your google email/i],
    ['email_in_use', /already linked to another google account/i],
    ['invalid_state', /sign-in session expired/i],
    ['sign_in_failed', /sign-in failed/i],
    ['something_unexpected', /sign-in failed/i],
  ])('explains the %s error in its own words', (code, message) => {
    renderAt(`/login?error=${code}`);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it('shows no alert when there is no error', () => {
    renderAt('/login');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
