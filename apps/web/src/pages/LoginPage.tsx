import { useSearchParams } from 'react-router-dom';

export function LoginPage() {
  const [params] = useSearchParams();
  const failed = params.has('error');

  return (
    <main className="page" style={{ textAlign: 'center', paddingTop: 64 }}>
      <div style={{ fontSize: 56 }} aria-hidden="true">
        🚀
      </div>
      <h1 style={{ margin: '8px 0 4px' }}>Learnly</h1>
      <p style={{ color: 'var(--text-muted)', marginBottom: 24 }}>
        Learn something new, one topic at a time.
      </p>
      {failed && (
        <p role="alert" className="alert" style={{ maxWidth: 360, margin: '0 auto 16px' }}>
          Sign-in was cancelled. Please try again.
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
