import { useEffect, useRef, useState } from 'react';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

let show: ((p: Pending) => void) | null = null;

/**
 * In-app replacement for window.confirm. Resolves true if the user confirms, false if they cancel,
 * press Escape, or another confirmation replaces this one. Needs <ConfirmDialogHost /> mounted.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) return resolve(window.confirm(options.message)); // host not mounted: fall back
    show({ ...options, resolve });
  });
}

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    show = (p) =>
      setPending((prev) => {
        prev?.resolve(false);
        return p;
      });
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d || !pending) return;
    if (!d.open) d.showModal();
    cancelRef.current?.focus(); // the safe choice gets focus, so Enter never discards by accident
  }, [pending]);

  const finish = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
    ref.current?.close();
  };

  return (
    <dialog
      ref={ref}
      className="modal card confirm"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      onCancel={(e) => {
        e.preventDefault(); // Escape: close through finish so the promise settles
        finish(false);
      }}
    >
      {pending && (
        <>
          <h2 id="confirm-title">{pending.title}</h2>
          <p id="confirm-message" className="muted">
            {pending.message}
          </p>
          <div className="confirm-actions">
            <button type="button" ref={cancelRef} onClick={() => finish(false)}>
              {pending.cancelLabel}
            </button>
            <button type="button" className={pending.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>
              {pending.confirmLabel}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
