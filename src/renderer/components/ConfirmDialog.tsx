import { useEffect } from 'react';
import { createPortal } from 'react-dom';

export function ConfirmDialog({ title, confirmLabel = 'Delete', onConfirm, onCancel }: {
  title: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}): React.ReactElement {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onCancel]);
  return createPortal(
    <div className="confirm-dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className="confirm-dialog" role="alertdialog" aria-modal="true" aria-label={title}>
        <p className="confirm-dialog-text">{title}</p>
        <div className="confirm-dialog-actions">
          <button type="button" className="confirm-dialog-confirm" onClick={onConfirm}>{confirmLabel}</button>
          <button type="button" className="secondary-button" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
