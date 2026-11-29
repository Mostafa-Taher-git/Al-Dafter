import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { Check, Copy, KeyRound, Link2, LoaderCircle, LockKeyhole, Monitor, QrCode, RefreshCw, ScanLine, ShieldCheck, Smartphone, Unplug, Wifi } from 'lucide-react';
import { credentialsToPairingCode, generateP2PRoom, pairingCodeToCredentials } from '../../shared/p2p.js';
import type { AppSettings, P2PSyncStatus } from '../../shared/types.js';
import { SyncStatusPill, syncStatusLabel } from './SyncStatusPill.js';

async function decodeQrImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not read the QR image.');
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const result = jsQR(image.data, image.width, image.height);
    if (!result?.data) throw new Error('No QR code was found in that image.');
    return result.data;
  } finally {
    bitmap.close();
  }
}

export function P2PSyncPanel({ settings, status, onSettings, onReconnect, onForceSync, onNotice, onError }: {
  settings: AppSettings;
  status: P2PSyncStatus;
  onSettings: (patch: Partial<AppSettings>) => Promise<boolean>;
  onReconnect: () => void;
  onForceSync: () => Promise<void>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const room = settings.p2pRoomId && settings.p2pEncryptionKey ? { roomId: settings.p2pRoomId, encryptionKey: settings.p2pEncryptionKey } : null;
  const pairingCode = room ? credentialsToPairingCode(room) : '';
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [joinValue, setJoinValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmUnpair, setConfirmUnpair] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (!pairingCode) { setQrDataUrl(''); return; }
    void QRCode.toDataURL(pairingCode, { width: 320, margin: 1, errorCorrectionLevel: 'M' }).then((value) => { if (!cancelled) setQrDataUrl(value); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [pairingCode]);

  const createRoom = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const credentials = generateP2PRoom();
      const saved = await onSettings({ p2pRoomId: credentials.roomId, p2pEncryptionKey: credentials.encryptionKey });
      if (saved) onNotice('Private sync room created. Pair another device with the QR code or pairing code.');
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

  const joinRoom = async (value: string): Promise<void> => {
    if (busy || !value.trim()) return;
    setBusy(true);
    try {
      const credentials = pairingCodeToCredentials(value);
      const saved = await onSettings({ p2pRoomId: credentials.roomId, p2pEncryptionKey: credentials.encryptionKey });
      if (saved) {
        setJoinValue('');
        onNotice('Paired securely. Local pages and peer updates will merge automatically.');
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

  const scanQr = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner');
        const result = await CapacitorBarcodeScanner.scanBarcode({
          hint: CapacitorBarcodeScannerTypeHint.QR_CODE,
          scanInstructions: 'Scan another device’s AL-Dafter pairing QR code',
          cameraDirection: 1,
        });
        await joinRoom(result.ScanResult);
      } else {
        fileRef.current?.click();
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

  const unpair = async (): Promise<void> => {
    if (!confirmUnpair) { setConfirmUnpair(true); return; }
    setBusy(true);
    try {
      const saved = await onSettings({ p2pRoomId: '', p2pEncryptionKey: '' });
      if (saved) {
        setConfirmUnpair(false);
        onNotice('Sync room unpaired. Your local pages were not deleted.');
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

  const statusDescription = status.state === 'synced'
    ? `${status.peers} ${status.peers === 1 ? 'peer is' : 'peers are'} online and encrypted updates are flowing.`
    : status.state === 'waiting'
      ? 'This device is ready. Leave AL-Dafter open while another paired device connects.'
      : status.state === 'syncing'
        ? 'Merging the latest encrypted updates with your local workspace.'
        : status.state === 'error'
          ? status.message ?? 'Sync needs attention. Reconnect to retry.'
          : 'No active peer connection. Local editing remains available.';

  return (
    <>
      <section className="settings-group">
        <h2>Peer-to-peer sync</h2>
        <p className="settings-group-description">Pair devices directly without an account, cloud database, or AL-Dafter server.</p>
        <div className="sync-status-card">
          <span className="sync-status-icon"><Wifi size={21} /></span>
          <div><strong>{syncStatusLabel(status)}</strong><p>{statusDescription}</p></div>
          <SyncStatusPill status={status} compact />
        </div>
        <div className="sync-explainer">
          <span><LockKeyhole size={15} /><span><strong>No account needed.</strong> The room ID and encryption key stay on paired devices.</span></span>
          <span><ShieldCheck size={15} /><span><strong>End-to-end encrypted.</strong> Yjs updates are encrypted before WebRTC transmission.</span></span>
          <span><Monitor size={15} /><span><strong>Offline-first.</strong> Local edits merge automatically when peers reconnect.</span></span>
        </div>
        {status.message && <div className="settings-inline-error" role="alert">{status.message}</div>}
      </section>

      {!room ? (
        <>
          <section className="settings-group">
            <h2>Create a sync room</h2>
            <p className="settings-group-description">Generate a room ID and encryption key on this device, then pair the others once.</p>
            <div className="settings-actions-row"><button type="button" className="primary-button" disabled={busy} onClick={() => void createRoom()}>{busy ? <LoaderCircle size={16} className="is-spinning" /> : <KeyRound size={16} />}Create private room</button></div>
          </section>
          <section className="settings-group">
            <h2>Pair with an existing room</h2>
            <p className="settings-group-description">Paste the pairing code, scan a QR code on mobile, or import a QR image on desktop.</p>
            <div className="pairing-card">
              <span className="pairing-expired-icon"><QrCode size={30} /></span>
              <div className="pairing-details">
                <label htmlFor="p2p-pairing-code">Pairing code</label>
                <textarea id="p2p-pairing-code" value={joinValue} onChange={(event) => setJoinValue(event.target.value)} rows={3} placeholder="ADP2P1.…" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                <small>The code contains the room ID and secret encryption key. Treat it like a password.</small>
                <div className="settings-actions-row">
                  <button type="button" className="primary-button" disabled={busy || !joinValue.trim()} onClick={() => void joinRoom(joinValue)}><Link2 size={15} />Pair securely</button>
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void scanQr()}>{busy ? <LoaderCircle size={15} className="is-spinning" /> : <ScanLine size={15} />}{Capacitor.isNativePlatform() ? 'Scan QR code' : 'Import QR image'}</button>
                  <input ref={fileRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Choose pairing QR image" onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void decodeQrImage(file).then(joinRoom).catch((error) => onError(error instanceof Error ? error.message : String(error)));
                  }} />
                </div>
              </div>
            </div>
          </section>
        </>
      ) : (
        <>
          <section className="settings-group">
            <h2>Pair a new device</h2>
            <p className="settings-group-description">Scan the QR code or copy the text pairing code. Paired devices reconnect automatically whenever AL-Dafter is open.</p>
            <div className="pairing-card">
              {qrDataUrl ? <img src={qrDataUrl} alt="AL-Dafter private sync pairing QR code" /> : <span className="pairing-expired-icon"><QrCode size={30} /></span>}
              <div className="pairing-details">
                <strong>Private sync room</strong>
                <p>Room ID: <code dir="ltr">{room.roomId}</code></p>
                <code dir="ltr">{pairingCode}</code>
                <small>This code contains the encryption key. Anyone with it can join this sync room.</small>
                <button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(pairingCode).then(() => onNotice('Pairing code copied.')).catch(() => onError('Could not copy the pairing code.'))}><Copy size={15} />Copy pairing code</button>
              </div>
            </div>
            <div className="settings-actions-row">
              <button type="button" className="secondary-button" onClick={onReconnect}><RefreshCw size={15} />Reconnect</button>
              <button type="button" className="primary-button" disabled={busy || status.state === 'syncing'} onClick={() => void onForceSync()}><RefreshCw size={15} />Force sync</button>
            </div>
          </section>

          <section className="settings-group">
            <h2>Connected devices</h2>
            <p className="settings-group-description">Peers are discovered through encrypted WebRTC signaling and connect directly.</p>
            <div className="device-list">
              <article className="device-card">
                <div className="device-card-header">
                  <span className="device-icon"><Monitor size={19} /></span>
                  <div className="device-identity"><strong>This device</strong><span>Local workspace · Online</span></div>
                  <span className="sync-status-pill is-compact" title="This device"><span className="sync-status-dot" style={{ background: '#4b9b6f' }} /></span>
                </div>
                <div className="device-card-footer">Room {room.roomId}</div>
              </article>
              <article className="device-card">
                <div className="device-card-header">
                  <span className="device-icon"><Smartphone size={19} /></span>
                  <div className="device-identity"><strong>{status.peers > 0 ? `${status.peers} paired ${status.peers === 1 ? 'peer' : 'peers'} online` : 'Waiting for paired peers'}</strong><span>{status.lastSyncedAt ? `Last synchronized ${new Date(status.lastSyncedAt).toLocaleTimeString()}` : 'No peer update received yet'}</span></div>
                  <SyncStatusPill status={status} compact />
                </div>
                <div className="device-card-footer">AES-256-GCM · PBKDF2 · WebRTC</div>
              </article>
            </div>
          </section>

          <section className="settings-group">
            <h2>Unpair / reset sync room</h2>
            <p className="settings-group-description">Disconnect this device without deleting local pages. Create a new room after unpairing if needed.</p>
            <div className="settings-actions-row"><button type="button" className={confirmUnpair ? 'danger-button' : 'secondary-button'} disabled={busy} onClick={() => void unpair()}><Unplug size={15} />{confirmUnpair ? 'Confirm unpair' : 'Unpair room'}</button></div>
          </section>
        </>
      )}
      <section className="settings-group">
        <div className="settings-info-card"><Check size={18} /><div><strong>Existing links stay intact</strong><p>Inline @ mentions, [[ page links, backlinks, synced blocks, and database relations continue to use the same local data models underneath Yjs.</p></div></div>
      </section>
    </>
  );
}
