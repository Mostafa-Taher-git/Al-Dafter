import { useRef } from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';

export function ConfirmDialog({ title, confirmLabel = 'Delete', onConfirm, onCancel }: {
  title: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}): React.ReactElement {
  const confirmedRef = useRef(false);
  return (
    <AlertDialog.Root open onOpenChange={(open) => { if (!open && !confirmedRef.current) onCancel(); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="confirm-dialog-backdrop" />
        <AlertDialog.Content className="confirm-dialog" aria-label={title}>
          <AlertDialog.Title className="confirm-dialog-text">{title}</AlertDialog.Title>
          <AlertDialog.Description className="visually-hidden">This action cannot be undone.</AlertDialog.Description>
          <div className="confirm-dialog-actions">
            <AlertDialog.Action
              className="confirm-dialog-confirm"
              onClick={() => { confirmedRef.current = true; onConfirm(); }}
            >{confirmLabel}</AlertDialog.Action>
            <AlertDialog.Cancel className="secondary-button">Cancel</AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
