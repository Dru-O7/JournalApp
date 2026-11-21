import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSession, type VerifiedRecovery } from '../session';
import { normaliseRecoveryCode, passwordProblem } from '../crypto';
import { Alert, LockIcon, PasswordField, TextField, useAction, useFieldError, usePageTitle } from '../components/ui';

export function LoginPage() {
  const { login, notice } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  usePageTitle('Sign in');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => login(username.trim(), password));
  };

  return (
    <main className="narrow">
      <div className="card">
        <h1 className="row">
          <LockIcon size={24} /> Sign in
        </h1>
        <p className="muted small">Your entries are decrypted on this device after you sign in.</p>
        <Alert kind="info">{notice}</Alert>
        <Alert>{error}</Alert>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="username">Username</label>
            <input id="username" type="text" value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} required />
          </div>
          <PasswordField id="password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
          <button className="primary full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="small" style={{ marginTop: '1rem' }}>
          New here? <Link to="/signup">Create a journal</Link> · <Link to="/recover">Forgot password?</Link>
        </p>
      </div>
    </main>
  );
}

export function SignupPage() {
  const { signup } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [email, setEmail] = useState('');
  const [weeklyReport, setWeeklyReport] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const { busy, error, run } = useAction();
  const { fail, errorFor, clear } = useFieldError();
  usePageTitle('Create your journal');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    clear();
    const problem = passwordProblem(password, username.trim());
    if (problem) return fail('su-password', problem);
    if (password !== confirm) return fail('su-confirm', 'Passwords do not match.');
    if (weeklyReport && !email.trim()) return fail('su-email', 'Add an email address for the weekly mood email, or turn it off below.');
    run(() => signup({ username: username.trim(), password, email, weeklyReport }));
  };

  return (
    <main className="narrow">
      <div className="card">
        <h1>Create your journal</h1>
        <p className="muted small">
          Everything you write is encrypted in your browser with a key derived from your password. Nobody else, including
          the people who run this service, can read it.
        </p>
        <Alert>{error}</Alert>
        <form onSubmit={submit} onChange={clear}>
          <div className="field">
            <label htmlFor="su-username">Username</label>
            <input
              id="su-username"
              type="text"
              value={username}
              autoComplete="username"
              pattern="[A-Za-z0-9_.\-]{3,32}"
              title="3–32 characters: letters, digits, _ . -"
              aria-describedby="su-username-hint"
              onChange={(e) => setUsername(e.target.value)}
              required
            />
            <div id="su-username-hint" className="hint">
              3–32 characters: letters, digits, _ . -
            </div>
          </div>
          <PasswordField
            id="su-password"
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            hint="At least 10 characters, not containing your username. A short sentence works well."
            error={errorFor('su-password')}
          />
          <PasswordField id="su-confirm" label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={errorFor('su-confirm')} />
          <TextField
            id="su-email"
            type="email"
            label="Email (optional)"
            value={email}
            onChange={setEmail}
            autoComplete="email"
            hint="Stored encrypted; used only for the weekly email."
            error={errorFor('su-email')}
          />
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={weeklyReport} onChange={(e) => setWeeklyReport(e.target.checked)} />
              <span>
                Send me a weekly mood summary by email.
                <span className="hint" style={{ display: 'block' }}>
                  To do this the server needs the 1–5 rating you give each day (never your writing or feelings). You can turn it off any time and those ratings are deleted.
                </span>
              </span>
            </label>
          </div>
          <div className="field">
            <label className="check">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} required />
              <span>
                I understand that my entries are encrypted with my password. If I forget it, only the recovery code I'm shown next can get
                them back.
              </span>
            </label>
          </div>
          <button className="primary full" disabled={busy}>
            {busy ? 'Creating keys…' : 'Create journal'}
          </button>
        </form>
        <p className="small" style={{ marginTop: '1rem' }}>
          Already have one? <Link to="/">Sign in</Link>
        </p>
      </div>
    </main>
  );
}

/**
 * Forgotten password, in two steps: first the username and recovery code are checked (by the server, and
 * by unwrapping the journal key in the browser); only then is a new password asked for.
 */
export function RecoverPage() {
  const { verifyRecovery, completeRecovery } = useSession();
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [verified, setVerified] = useState<VerifiedRecovery | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const { busy, error, setError, run } = useAction();
  const { fail, errorFor, clear } = useFieldError();
  const newPasswordRef = useRef<HTMLDivElement>(null);
  usePageTitle('Reset password');

  useEffect(() => {
    if (verified) newPasswordRef.current?.querySelector('input')?.focus();
  }, [verified]);

  const check = (e: FormEvent) => {
    e.preventDefault();
    clear();
    if (!normaliseRecoveryCode(code)) return fail('r-code', 'A recovery code has 32 letters and digits, like 7K3M-Q9TB-…');
    run(async () => setVerified(await verifyRecovery(username.trim(), code)));
  };

  const reset = (e: FormEvent) => {
    e.preventDefault();
    clear();
    if (!verified) return;
    const problem = passwordProblem(password, verified.username);
    if (problem) return fail('r-new', problem);
    if (password !== confirm) return fail('r-confirm', 'Passwords do not match.');
    run(() => completeRecovery(verified, password));
  };

  const back = () => {
    setVerified(null);
    setPassword('');
    setConfirm('');
    setError(null);
    clear();
  };

  return (
    <main className="narrow">
      <div className="card">
        <h1 className="row">
          <LockIcon size={24} /> Reset password
        </h1>
        <p className="muted small">
          {verified
            ? 'Choose a new password. Your entries stay readable, and every other device is signed out.'
            : 'Enter your username and the recovery code you saved when you set up your journal.'}
        </p>
        <Alert>{error}</Alert>
        {!verified ? (
          <form onSubmit={check} onChange={clear}>
            <div className="field">
              <label htmlFor="r-username">Username</label>
              <input id="r-username" type="text" value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} required />
            </div>
            <TextField
              id="r-code"
              label="Recovery code"
              value={code}
              onChange={setCode}
              autoComplete="off"
              hint="32 letters and digits. Dashes, spaces and case don't matter."
              error={errorFor('r-code')}
            />
            <button className="primary full" disabled={busy}>
              {busy ? 'Checking…' : 'Continue'}
            </button>
          </form>
        ) : (
          <form onSubmit={reset} onChange={clear}>
            <Alert kind="ok">
              Recovery code accepted for <strong>{verified.username}</strong>.
            </Alert>
            {/* Lets password managers save the new password under the right account. */}
            <input type="text" autoComplete="username" value={verified.username} readOnly hidden />
            <div ref={newPasswordRef}>
              <PasswordField id="r-new" label="New password" value={password} onChange={setPassword} autoComplete="new-password" error={errorFor('r-new')} />
            </div>
            <PasswordField id="r-confirm" label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={errorFor('r-confirm')} />
            <button className="primary full" disabled={busy}>
              {busy ? 'Re-encrypting…' : 'Set new password'}
            </button>
            <button type="button" className="ghost full" style={{ marginTop: '0.5rem' }} disabled={busy} onClick={back}>
              Back
            </button>
          </form>
        )}
        <p className="small" style={{ marginTop: '1rem' }}>
          Remembered it? <Link to="/">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
