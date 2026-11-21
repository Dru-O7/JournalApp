import { useEffect, useRef, useState } from 'react';
import { useSession } from '../session';
import { downloadFile } from '../export';

const INTRO = {
  signup: 'If you ever forget your password, this code is the only way back into your journal.',
  replaced: 'Your new recovery code is ready. The previous one no longer works.',
  reset: 'Your password was changed. The code you just used no longer works, so here is a new one.',
};

/**
 * Shows a recovery code exactly once. The server never sees the code, so it cannot be shown again or
 * reset; the dialog only closes after the user confirms they saved it.
 */
export function RecoveryCodeDialog() {
  const { me, recoveryCode, dismissRecoveryCode } = useSession();
  const ref = useRef<HTMLDialogElement>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (recoveryCode && !d.open) {
      setSaved(false);
      setCopied(false);
      d.showModal();
    } else if (!recoveryCode && d.open) d.close();
  }, [recoveryCode]);

  if (!recoveryCode) return <dialog ref={ref} className="modal card" />;
  const { code, reason } = recoveryCode;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    // Escape must not dismiss it: the code cannot be shown again.
    <dialog ref={ref} className="modal card recovery" aria-labelledby="rc-title" onCancel={(e) => e.preventDefault()}>
      <h2 id="rc-title">Save your recovery code</h2>
      <p className="small">{INTRO[reason]}</p>
      <p className="small muted">
        Keep it somewhere safe and private, like a password manager or on paper. It will not be shown again, and nobody,
        including us, can reset it for you.
      </p>
      <output className="recovery-code" aria-label="Recovery code">
        {code}
      </output>
      <div className="row">
        <button type="button" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          onClick={() =>
            downloadFile(
              `journal-recovery-code-${me?.username ?? 'account'}.txt`,
              `Journal recovery code for ${me?.username ?? 'your account'}\n\n${code}\n\nUse it on the sign-in page under "Forgot password?". It works once; you get a new code after using it.\n`,
              'text/plain;charset=utf-8',
            )
          }
        >
          Download .txt
        </button>
      </div>
      <label className="check" style={{ marginTop: '1rem' }}>
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>I have saved my recovery code</span>
      </label>
      <div className="confirm-actions" style={{ marginTop: '1rem' }}>
        <button type="button" className="primary" disabled={!saved} onClick={dismissRecoveryCode}>
          Done
        </button>
      </div>
    </dialog>
  );
}
