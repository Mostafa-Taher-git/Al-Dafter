import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, Unlock, X } from 'lucide-react';
import type { SectionPasswordLock, SidebarGroup } from '../../shared/types.js';
import { hashSectionPassword, verifySectionPassword } from '../../shared/section-lock.js';
import { shouldAutoFocusInput } from '../viewport';
import { WorkspaceDialog } from './RadixUI';

export interface SectionUnlockDialogProps {
  section: SidebarGroup | null;
  reason?: string;
  onClose: () => void;
  onUnlocked: (section: SidebarGroup) => void;
}

export function SectionUnlockDialog({ section, reason, onClose, onUnlocked }: SectionUnlockDialogProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPassword('');
    setShowPassword(false);
    setChecking(false);
    setError(null);
  }, [section?.id, section?.passwordLock?.updatedAt]);

  if (!section || !section.passwordLock) return null;
  const lock = section.passwordLock;

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!password) {
      setError('Enter the section password.');
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const ok = await verifySectionPassword(password, lock);
      if (!ok) {
        setError('Incorrect password. Please try again.');
        return;
      }
      setPassword('');
      onUnlocked(section);
    } finally {
      setChecking(false);
    }
  };

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open && !checking) onClose(); }}
      ariaLabel={`Unlock ${section.name}`}
      title={`Unlock ${section.name}`}
      className="section-lock-dialog"
      overlayClassName="modal-backdrop section-lock-backdrop"
    >
      <div className="section-lock-dialog-head">
        <span className="section-lock-dialog-icon" aria-hidden="true"><Lock size={18} /></span>
        <div className="section-lock-dialog-titles">
          <h3>Unlock {section.name}</h3>
          <p>{reason || 'This password locks the section in AL-Dafter and its local MCP server across synced devices. For full-disk encryption, use your OS disk encryption.'}</p>
        </div>
        <button type="button" className="icon-button small" aria-label="Close unlock dialog" disabled={checking} onClick={onClose}><X size={16} /></button>
      </div>
      <form className="section-lock-dialog-form" onSubmit={submit}>
        <label className="section-lock-field">
          <span>Section password</span>
          <div className="section-lock-input-wrap">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => { setPassword(event.target.value); if (error) setError(null); }}
              placeholder="Enter password"
              autoFocus={shouldAutoFocusInput()}
              autoComplete="off"
              disabled={checking}
              aria-label="Section password"
            />
            <button
              type="button"
              className="icon-button small"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((value) => !value)}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </label>
        {lock.hint && <p className="section-lock-hint">Hint: {lock.hint}</p>}
        {error && <p className="section-lock-error" role="alert">{error}</p>}
        <div className="section-lock-actions">
          <button type="button" className="secondary-button" disabled={checking} onClick={onClose}>Cancel</button>
          <button type="submit" className="primary-button" disabled={checking || !password}>
            <Unlock size={14} />
            {checking ? 'Verifying…' : 'Unlock'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

export type SectionPasswordDialogMode = 'set' | 'change' | 'remove';

export interface SectionPasswordDialogProps {
  section: SidebarGroup | null;
  mode: SectionPasswordDialogMode;
  onClose: () => void;
  onSaveLock: (sectionId: string, nextLock: SectionPasswordLock | undefined) => Promise<boolean>;
}

export function SectionPasswordDialog({ section, mode, onClose, onSaveLock }: SectionPasswordDialogProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [hint, setHint] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setHint(mode === 'change' ? (section?.passwordLock?.hint ?? '') : '');
    setShowPasswords(false);
    setSaving(false);
    setError(null);
  }, [section?.id, mode, section?.passwordLock?.hint]);

  if (!section) return null;

  const title = mode === 'set'
    ? `Lock "${section.name}" with a password`
    : mode === 'change'
      ? `Change password for "${section.name}"`
      : `Remove password from "${section.name}"`;

  const description = mode === 'remove'
    ? 'Enter the current password to remove protection from this section across all synced devices.'
    : 'Pages and subpages inside this section cannot be opened anywhere without this password. The lock syncs to all paired devices.';

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);

    if ((mode === 'change' || mode === 'remove') && section.passwordLock) {
      if (!currentPassword) {
        setError('Enter the current section password.');
        return;
      }
      setSaving(true);
      const valid = await verifySectionPassword(currentPassword, section.passwordLock);
      if (!valid) {
        setSaving(false);
        setError('Current password is incorrect.');
        return;
      }
      if (mode === 'remove') {
        try {
          const saved = await onSaveLock(section.id, undefined);
          if (saved) onClose();
        } finally {
          setSaving(false);
        }
        return;
      }
    }

    if (newPassword.length < 4) {
      setSaving(false);
      setError('Password must be at least 4 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setSaving(false);
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const nextLock = await hashSectionPassword(newPassword, hint);
      const saved = await onSaveLock(section.id, nextLock);
      if (saved) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const inputType = showPasswords ? 'text' : 'password';

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open && !saving) onClose(); }}
      ariaLabel={title}
      title={title}
      className="section-lock-dialog"
      overlayClassName="modal-backdrop section-lock-backdrop"
    >
      <div className="section-lock-dialog-head">
        <span className="section-lock-dialog-icon" aria-hidden="true">
          {mode === 'remove' ? <Unlock size={18} /> : mode === 'change' ? <KeyRound size={18} /> : <ShieldCheck size={18} />}
        </span>
        <div className="section-lock-dialog-titles">
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <button type="button" className="icon-button small" aria-label="Close password dialog" disabled={saving} onClick={onClose}><X size={16} /></button>
      </div>
      <form className="section-lock-dialog-form" onSubmit={submit}>
        {(mode === 'change' || mode === 'remove') && (
          <label className="section-lock-field">
            <span>Current password</span>
            <input
              type={inputType}
              value={currentPassword}
              onChange={(event) => { setCurrentPassword(event.target.value); if (error) setError(null); }}
              placeholder="Enter current password"
              autoFocus={shouldAutoFocusInput()}
              autoComplete="off"
              disabled={saving}
              aria-label="Current password"
            />
          </label>
        )}
        {mode !== 'remove' && (
          <>
            <label className="section-lock-field">
              <span>{mode === 'change' ? 'New password' : 'Password'}</span>
              <input
                type={inputType}
                value={newPassword}
                onChange={(event) => { setNewPassword(event.target.value); if (error) setError(null); }}
                placeholder="At least 4 characters"
                autoFocus={mode === 'set' && shouldAutoFocusInput()}
                autoComplete="new-password"
                disabled={saving}
                aria-label={mode === 'change' ? 'New password' : 'Password'}
              />
            </label>
            <label className="section-lock-field">
              <span>Confirm password</span>
              <input
                type={inputType}
                value={confirmPassword}
                onChange={(event) => { setConfirmPassword(event.target.value); if (error) setError(null); }}
                placeholder="Re-enter password"
                autoComplete="new-password"
                disabled={saving}
                aria-label="Confirm password"
              />
            </label>
            <label className="section-lock-field">
              <span>Password hint <small>(optional)</small></span>
              <input
                type="text"
                value={hint}
                onChange={(event) => setHint(event.target.value)}
                placeholder="Optional reminder shown on unlock"
                maxLength={80}
                disabled={saving}
                aria-label="Password hint"
              />
            </label>
            <p className="section-lock-note">Locks access in the AL-Dafter UI and local MCP server using a PBKDF2-SHA256 hash (synced via encrypted P2P). Local database files on disk are not full-disk encrypted — rely on OS device encryption for at-rest disk protection. Remember your password — there is no cloud recovery.</p>
          </>
        )}
        <label className="section-lock-show-toggle">
          <input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
          <span>Show passwords</span>
        </label>
        {error && <p className="section-lock-error" role="alert">{error}</p>}
        <div className="section-lock-actions">
          <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className={mode === 'remove' ? 'secondary-button danger-text' : 'primary-button'} disabled={saving}>
            {saving ? 'Saving…' : mode === 'set' ? 'Lock section' : mode === 'change' ? 'Update password' : 'Remove password'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
