import { confirmDialog } from './components/ConfirmDialog';
import { clearDraft } from './drafts';

/**
 * Tracks whether the entry editor holds unsaved writing, so anything that would throw it away
 * (opening another day, closing the editor, signing out, leaving the page) can ask first.
 */
let unsaved = false;

export function setUnsaved(value: boolean) {
  unsaved = value;
}

export function hasUnsaved(): boolean {
  return unsaved;
}

/** Resolves true when it is fine to continue: nothing unsaved, or the user agreed to discard it. */
export async function confirmDiscard(): Promise<boolean> {
  if (!unsaved) return true;
  const ok = await confirmDialog({
    title: 'Discard your changes?',
    message: "Your changes to today's entry haven't been saved.",
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    danger: true,
  });
  if (ok) {
    unsaved = false;
    clearDraft();
  }
  return ok;
}
