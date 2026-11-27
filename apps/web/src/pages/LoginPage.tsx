import { useSearchParams } from 'react-router-dom';

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Sign-in was cancelled. Please try again.',
  account_disabled: 'Your account has been disabled. Please contact an administrator.',
  email_not_verified: 'Please verify your Google email address and try again.',
  email_in_use: 'This email is already linked to another Google account. Please contact an administrator.',
  invalid_state: 'Your sign-in session expired. Please try again.',
};
const GENERIC_ERROR = 'Sign-in failed. Please try again.';

export function LoginPage() {
  const [params] = useSearchParams();
  const errorCode = params.get('error');
  const errorMessage = errorCode === null ? null : (ERROR_MESSAGES[errorCode] ?? GENERIC_ERROR);

  return (
    <main className="page" style={{ textAlign: 'center', paddingTop: 64 }}>
      <div style={{ fontSize: 56 }} aria-hidden="true">
        🚀
      </div>
      <h1 style={{ margin: '8px 0 4px' }}>Learnly</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: 24 }}>
        Learn something new, one topic at a time.
      </p>
      {errorMessage && (
        <p role="alert" className="alert" style={{ maxWidth: 360, margin: '0 auto 16px' }}>
          {errorMessage}
        </p>
      )}
      <a className="btn" href="/auth/google">
        Continue with Google
      </a>
      <p style={{ color: 'var(--text-faint)', fontSize: 12, marginTop: 16 }}>
        New accounts start as students.
      </p>
    </main>
  );
}
