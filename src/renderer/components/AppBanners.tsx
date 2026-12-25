import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { api } from '../api';
import type { Toast } from '../app-defaults';

export function AppBanners({ updateReady, onDismissUpdate, toast, onDismissToast, notificationsEnabled }: {
  updateReady: string | null;
  onDismissUpdate: () => void;
  toast: Toast | null;
  onDismissToast: () => void;
  notificationsEnabled: boolean;
}): React.ReactElement {
  return (
    <>
      {updateReady && (
        <div className="update-ready-banner" role="status">
          <Download size={17} />
          <div><strong>AL-Dafter {updateReady} is ready</strong><span>The update will install when you restart.</span></div>
          <button type="button" className="secondary-button" onClick={() => {
            if (!window.confirm('Restart AL-Dafter and install the downloaded update?')) return;
            void api.updates.install();
          }}>Restart now</button>
          <button type="button" className="icon-button small" aria-label="Dismiss update ready" onClick={onDismissUpdate}><X size={15} /></button>
        </div>
      )}
      {toast && (toast.kind === 'error' || notificationsEnabled) && createPortal(
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span dir="auto">{toast.text}</span>
          <button type="button" className="icon-button small" onClick={onDismissToast} aria-label="Dismiss notification">×</button>
        </div>,
        document.body,
      )}
    </>
  );
}
