import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { deriveKeys, passwordProblem, unwrapDataKey } from '../crypto';
import { useSession } from '../session';
import { loadEntries } from '../entries';
import { downloadFile, toJson, toMarkdown } from '../export';
import { localIso } from '../activity';
import { Alert, PasswordField, TextField, useAction, useFieldError, usePageTitle } from '../components/ui';

export function SettingsPage() {
  usePageTitle('Settings');
  return (
    <div className="settings">
      <h1>Settings</h1>
      <section className="settings-group" aria-labelledby="sg-account">
        <h2 id="sg-account">Account</h2>
        <ProfileCard />
        <CredentialsCard />
      </section>
      <section className="settings-group" aria-labelledby="sg-security">
        <h2 id="sg-security">Security</h2>
        <RecoveryCard />
        <SessionsCard />
      </section>
      <section className="settings-group" aria-labelledby="sg-data">
        <h2 id="sg-data">Your data</h2>
        <ExportCard />
      </section>
      <section className="settings-group danger" aria-labelledby="sg-danger">
        <h2 id="sg-danger">Danger zone</h2>
        <DeleteCard />
      </section>
    </div>
  );
}

function ProfileCard() {
  const { me, setMe } = useSession();
  const [email, setEmail] = useState(me?.email ?? '');
  const [weeklyReport, setWeeklyReport] = useState(me?.weeklyReport ?? false);
  const [ok, setOk] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const { fail, errorFor, clear } = useFieldError();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setOk(null);
    clear();
    if (weeklyReport && !email.trim()) return fail('p-email', 'Add an email address for the weekly mood email, or turn it off below.');
    const turningOff = me?.weeklyReport && !weeklyReport;
    run(async () => {
      setMe(await api.updateProfile({ email, weeklyReport }));
      setOk(turningOff ? 'Saved. Ratings previously shared for the weekly email were deleted.' : 'Saved.');
    });
  };

  return (
    <form className="setting" onSubmit={submit} onChange={clear}>
      <h3>Email &amp; weekly report</h3>
      <p className="muted small">Stored encrypted. Used only to send your weekly email.</p>
      <Alert>{error}</Alert>
      <Alert kind="ok">{ok}</Alert>
      <TextField id="p-email" type="email" label="Email" value={email} onChange={setEmail} autoComplete="email" error={errorFor('p-email')} />
      <div className="field">
        <label className="check">
          <input type="checkbox" checked={weeklyReport} onChange={(e) => setWeeklyReport(e.target.checked)} />
          <span>
            Weekly mood email
            <span className="hint" style={{ display: 'block' }}>
              Shares only the 1–5 rating you give each day, never your writing or feelings. Turning this off deletes those ratings from the server.
            </span>
          </span>
        </label>
      </div>
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  );
}

function ExportCard() {
  const { me, dataKey } = useSession();
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const exportAs = (format: 'md' | 'json') =>
    run(async () => {
      if (!me || !dataKey) return;
      setDone(null);
      const entries = await loadEntries(dataKey);
      const now = new Date();
      const name = `journal-${me.username}-${localIso(now)}.${format}`;
      if (format === 'md') downloadFile(name, toMarkdown(entries, me.username, now), 'text/markdown;charset=utf-8');
      else downloadFile(name, toJson(entries, me.username, now), 'application/json');
      setDone(`Downloaded ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} as ${name}.`);
    });

  return (
    <div className="setting">
      <h3>Export your journal</h3>
      <p className="muted small">
        Downloads every entry, decrypted on this device. <strong>The file is not encrypted</strong>, so keep it somewhere safe.
      </p>
      <Alert>{error}</Alert>
      <Alert kind="ok">{done}</Alert>
      <div className="row">
        <button disabled={busy} onClick={() => exportAs('md')}>
          {busy ? 'Decrypting…' : 'Download Markdown'}
        </button>
        <button disabled={busy} onClick={() => exportAs('json')}>
          Download JSON
        </button>
      </div>
    </div>
  );
}

function RecoveryCard() {
  const { me, setUpRecovery } = useSession();
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  const has = me?.hasRecovery ?? false;
  // The journal page's reminder links here.
  useEffect(() => {
    if (window.location.hash === '#recovery') document.getElementById('recovery')?.scrollIntoView({ block: 'center' });
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await setUpRecovery(password);
      setPassword('');
    });
  };

  return (
    <form className="setting" id="recovery" onSubmit={submit}>
      <h3>Recovery code</h3>
      <p className="muted small">
        {has
          ? 'Set up. If you forget your password, use it on the sign-in page. Make a new one if you lost it or think someone saw it; the old one stops working.'
          : 'Not set up. Without one, forgetting your password means losing every entry for good.'}
      </p>
      <Alert>{error}</Alert>
      <PasswordField id="rc-password" label="Current password" value={password} onChange={setPassword} autoComplete="current-password" />
      <button className={has ? undefined : 'primary'} disabled={busy}>
        {busy ? 'Creating…' : has ? 'Replace recovery code' : 'Create recovery code'}
      </button>
    </form>
  );
}

function CredentialsCard() {
  const { me, changeCredentials } = useSession();
  const [current, setCurrent] = useState('');
  const [username, setUsername] = useState(me?.username ?? '');
  const [next, setNext] = useState('');
  const [confirmNext, setConfirmNext] = useState('');
  const [ok, setOk] = useState(false);
  const { busy, error, run } = useAction();
  const { fail, errorFor, clear } = useFieldError();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setOk(false);
    clear();
    const problem = passwordProblem(next, username.trim());
    if (problem) return fail('c-new', problem);
    if (next !== confirmNext) return fail('c-confirm', 'New passwords do not match.');
    run(async () => {
      await changeCredentials(current, username.trim(), next);
      setCurrent('');
      setNext('');
      setConfirmNext('');
      setOk(true);
    });
  };

  return (
    <form className="setting" onSubmit={submit} onChange={clear}>
      <h3>Username &amp; password</h3>
      <p className="muted small">
        Your journal key is re-encrypted with the new password on this device. Other devices are signed out.
      </p>
      <Alert>{error}</Alert>
      {ok && <Alert kind="ok">Updated. You're still signed in here.</Alert>}
      <PasswordField id="c-current" label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
      <div className="field">
        <label htmlFor="c-username">Username</label>
        <input
          id="c-username"
          type="text"
          value={username}
          autoComplete="username"
          pattern="[A-Za-z0-9_.\-]{3,32}"
          onChange={(e) => setUsername(e.target.value)}
          required
        />
      </div>
      <PasswordField id="c-new" label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="Re-enter your current password here to change only the username." error={errorFor('c-new')} />
      <PasswordField id="c-confirm" label="Confirm new password" value={confirmNext} onChange={setConfirmNext} autoComplete="new-password" error={errorFor('c-confirm')} />
      <button className="primary" disabled={busy}>
        {busy ? 'Re-encrypting…' : 'Update'}
      </button>
    </form>
  );
}

function SessionsCard() {
  const { logout } = useSession();
  const { busy, error, run } = useAction();
  return (
    <div className="setting">
      <h3>Sessions</h3>
      <p className="muted small">Sign out on every device, including this one. Useful if you used a shared computer.</p>
      <Alert>{error}</Alert>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            await api.logoutEverywhere();
            logout('Signed out on all devices.');
          })
        }
      >
        Sign out everywhere
      </button>
    </div>
  );
}

function DeleteCard() {
  const { me, logout } = useSession();
  const [password, setPassword] = useState('');
  // Step 2 holds the auth key derived (and checked) in step 1, so the password is not re-typed.
  const [authKey, setAuthKey] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const { busy, error, setError, run } = useAction();
  const { fail, errorFor, clear } = useFieldError();
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (authKey) confirmRef.current?.focus();
  }, [authKey]);

  const checkPassword = (e: FormEvent) => {
    e.preventDefault();
    clear();
    if (!me) return;
    run(async () => {
      const keys = await deriveKeys(me.username, password);
      try {
        // Same check as unlocking: only the right password unwraps this account's key.
        await unwrapDataKey(me, keys.kek);
      } catch {
        return fail('d-password', 'That password is not correct.');
      }
      setAuthKey(keys.authKey);
    });
  };

  const cancel = () => {
    setAuthKey(null);
    setTyped('');
    setPassword('');
    setError(null);
  };

  const remove = (e: FormEvent) => {
    e.preventDefault();
    if (!me || !authKey || typed !== me.username) return;
    run(async () => {
      await api.deleteAccount(authKey);
      logout('Your account and all entries were deleted.');
    });
  };

  if (authKey && me)
    return (
      <form className="setting danger-zone" onSubmit={remove}>
        <h3>Delete account</h3>
        <p className="small">
          This permanently deletes <strong>{me.username}</strong> and every journal entry from the server. It cannot be undone.
        </p>
        <Alert>{error}</Alert>
        <div className="field">
          <label htmlFor="d-confirm">
            Type <strong>{me.username}</strong> to confirm
          </label>
          <input ref={confirmRef} id="d-confirm" type="text" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div className="row">
          <button className="danger" disabled={busy || typed !== me.username}>
            {busy ? 'Deleting…' : `Delete ${me.username} forever`}
          </button>
          <button type="button" className="ghost" onClick={cancel}>
            Cancel
          </button>
        </div>
      </form>
    );

  return (
    <form className="setting" onSubmit={checkPassword} onChange={clear}>
      <h3>Delete account</h3>
      <p className="muted small">Permanently deletes your account and all of your entries from the server.</p>
      <Alert>{error}</Alert>
      <PasswordField id="d-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" error={errorFor('d-password')} />
      <button className="danger" disabled={busy}>
        {busy ? 'Checking…' : 'Continue to delete'}
      </button>
    </form>
  );
}
