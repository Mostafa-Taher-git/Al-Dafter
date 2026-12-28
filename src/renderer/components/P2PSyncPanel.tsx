import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { Check, ChevronDown, ChevronRight, Copy, Globe2, KeyRound, Link2, LoaderCircle, LockKeyhole, Monitor, QrCode, RefreshCw, ScanLine, Server, ShieldCheck, Smartphone, Unplug, Wifi } from 'lucide-react';
import { credentialsToPairingCode, generateP2PRoom, pairingCodeToCredentials } from '../../shared/p2p.js';
import { DEFAULT_SIGNALING_SERVERS, DEFAULT_STUN_SERVERS, detectLocalDeviceInfo, validateIceServer, validateSignalingUrl } from '../p2p-sync.js';
import type { AppSettings, P2PDeviceKind, P2PIceServerConfig, P2PPeerDevice, P2PSyncStatus } from '../../shared/types.js';
import { SyncStatusPill, syncStatusLabel } from './SyncStatusPill.js';

function DeviceKindIcon({ kind }: { kind: P2PDeviceKind }): React.ReactElement {
  if (kind === 'desktop') return <Monitor size={19} />;
  if (kind === 'mobile') return <Smartphone size={19} />;
  if (kind === 'web') return <Globe2 size={19} />;
  return <Wifi size={19} />;
}

export function formatDeviceLabel(kind: P2PDeviceKind, platform: string): string {
  if (kind === 'desktop') return platform && platform !== 'Desktop' ? `Desktop · ${platform}` : 'Desktop';
  if (kind === 'mobile') return platform && platform !== 'Mobile' ? `Mobile · ${platform}` : 'Mobile';
  if (kind === 'web') return 'Web browser';
  return 'Paired device';
}

export function buildPeerDisplayList(peerDevices: P2PPeerDevice[] | undefined, peerCount: number): Array<P2PPeerDevice & { displayLabel: string }> {
  const remotePeers: P2PPeerDevice[] = Array.isArray(peerDevices) && peerDevices.length > 0
    ? peerDevices
    : Array.from({ length: Math.max(0, peerCount) }, (_, index) => ({
        peerId: `peer-${index + 1}`,
        kind: 'unknown' as const,
        platform: 'Paired device',
      }));
  const labelTotals = new Map<string, number>();
  for (const peer of remotePeers) {
    const base = formatDeviceLabel(peer.kind, peer.platform);
    labelTotals.set(base, (labelTotals.get(base) ?? 0) + 1);
  }
  const labelSeen = new Map<string, number>();
  return remotePeers.map((peer) => {
    const base = formatDeviceLabel(peer.kind, peer.platform);
    const count = (labelSeen.get(base) ?? 0) + 1;
    labelSeen.set(base, count);
    const displayLabel = (labelTotals.get(base) ?? 0) > 1 ? `${base} #${count}` : base;
    return { ...peer, displayLabel };
  });
}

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
  const [networkOpen, setNetworkOpen] = useState(false);
  const [signalingDraft, setSignalingDraft] = useState((settings.p2pSignalingUrls ?? []).join('\n'));
  const [turnUrlDraft, setTurnUrlDraft] = useState(settings.p2pIceServers?.[0]?.urls ?? '');
  const [turnUserDraft, setTurnUserDraft] = useState(settings.p2pIceServers?.[0]?.username ?? '');
  const [turnPassDraft, setTurnPassDraft] = useState(settings.p2pIceServers?.[0]?.credential ?? '');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSignalingDraft((settings.p2pSignalingUrls ?? []).join('\n'));
    setTurnUrlDraft(settings.p2pIceServers?.[0]?.urls ?? '');
    setTurnUserDraft(settings.p2pIceServers?.[0]?.username ?? '');
    setTurnPassDraft(settings.p2pIceServers?.[0]?.credential ?? '');
  }, [settings.p2pIceServers, settings.p2pSignalingUrls]);

  const saveNetworkConfig = async (): Promise<void> => {
    if (busy) return;
    const rawLines = signalingDraft.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const validSignaling: string[] = [];
    for (const line of rawLines) {
      const checked = validateSignalingUrl(line);
      if (!checked) {
        onError(`Invalid signaling URL: "${line}". Use wss:// (or ws:// for localhost/LAN).`);
        return;
      }
      validSignaling.push(checked);
    }
    const iceServers: P2PIceServerConfig[] = [];
    if (turnUrlDraft.trim()) {
      const candidate: P2PIceServerConfig = {
        urls: turnUrlDraft.trim(),
        ...(turnUserDraft.trim() ? { username: turnUserDraft.trim() } : {}),
        ...(turnPassDraft.trim() ? { credential: turnPassDraft.trim() } : {}),
      };
      if (!validateIceServer(candidate)) {
        onError('Invalid STUN/TURN URL. Use stun:, turn:, or turns: followed by host:port.');
        return;
      }
      iceServers.push(candidate);
    }
    setBusy(true);
    try {
      const saved = await onSettings({
        p2pSignalingUrls: validSignaling,
        p2pIceServers: iceServers,
      });
      if (saved) onNotice('Network & relay settings saved for this device.');
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

  const resetNetworkConfig = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await onSettings({ p2pSignalingUrls: [], p2pIceServers: [] });
      if (saved) {
        setSignalingDraft('');
        setTurnUrlDraft('');
        setTurnUserDraft('');
        setTurnPassDraft('');
        onNotice('Restored default signaling and STUN servers.');
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally { setBusy(false); }
  };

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
        <p className="settings-group-description" dir="auto">Pair devices directly without an account, cloud database, or AL-Dafter server.</p>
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
            <p className="settings-group-description" dir="auto">Generate a room ID and encryption key on this device, then pair the others once.</p>
            <div className="settings-actions-row"><button type="button" className="primary-button" disabled={busy} onClick={() => void createRoom()}>{busy ? <LoaderCircle size={16} className="is-spinning" /> : <KeyRound size={16} />}Create private room</button></div>
          </section>
          <section className="settings-group">
            <h2>Pair with an existing room</h2>
            <p className="settings-group-description" dir="auto">Paste the pairing code, scan a QR code on mobile, or import a QR image on desktop.</p>
            <div className="pairing-card">
              <span className="pairing-expired-icon"><QrCode size={30} /></span>
              <div className="pairing-details">
                <label htmlFor="p2p-pairing-code" dir="auto">Pairing code</label>
                <textarea id="p2p-pairing-code" dir="ltr" value={joinValue} onChange={(event) => setJoinValue(event.target.value)} rows={3} placeholder="ADP2P1.…" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
                <small dir="auto">The code contains the room ID and secret encryption key. Treat it like a password.</small>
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
            <p className="settings-group-description" dir="auto">Scan the QR code or copy the text pairing code. Paired devices reconnect automatically whenever AL-Dafter is open.</p>
            <div className="pairing-card">
              {qrDataUrl ? <img src={qrDataUrl} alt="AL-Dafter private sync pairing QR code" /> : <span className="pairing-expired-icon"><QrCode size={30} /></span>}
              <div className="pairing-details">
                <strong dir="auto">Private sync room</strong>
                <p dir="auto">Room ID: <code dir="ltr">{room.roomId}</code></p>
                <code dir="ltr">{pairingCode}</code>
                <small dir="auto">This code contains the encryption key. Anyone with it can join this sync room.</small>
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
            <p className="settings-group-description" dir="auto">
              {status.peers > 0
                ? `${status.peers} paired ${status.peers === 1 ? 'peer' : 'peers'} online — connected directly via encrypted WebRTC.`
                : 'Peers are discovered through encrypted WebRTC signaling and connect directly.'}
            </p>
            {(() => {
              const localInfo = detectLocalDeviceInfo();
              const localSubtitle = `${formatDeviceLabel(localInfo.kind, localInfo.platform)} · Online`;
              const remotePeers = buildPeerDisplayList(status.peerDevices, status.peers);
              return (
                <div className="device-list">
                  <article className="device-card" data-device-kind={localInfo.kind}>
                    <div className="device-card-header">
                      <span className="device-icon"><DeviceKindIcon kind={localInfo.kind} /></span>
                      <div className="device-identity"><strong dir="auto">This device</strong><span dir="ltr">{localSubtitle}</span></div>
                      <span className="sync-status-pill is-compact" title="This device"><span className="sync-status-dot" style={{ background: '#4b9b6f' }} /></span>
                    </div>
                    <div className="device-card-footer" dir="ltr">Room {room.roomId}</div>
                  </article>
                  {remotePeers.length === 0 ? (
                    <article className="device-card" data-device-kind="waiting">
                      <div className="device-card-header">
                        <span className="device-icon"><Wifi size={19} /></span>
                        <div className="device-identity"><strong dir="auto">Waiting for paired peers</strong><span dir="auto">{status.lastSyncedAt ? `Last synchronized ${new Date(status.lastSyncedAt).toLocaleTimeString()}` : 'No peer update received yet'}</span></div>
                        <SyncStatusPill status={status} compact />
                      </div>
                      <div className="device-card-footer" dir="ltr">AES-256-GCM · PBKDF2 · WebRTC</div>
                    </article>
                  ) : remotePeers.map((peer) => (
                    <article className="device-card" key={peer.peerId} data-device-kind={peer.kind}>
                      <div className="device-card-header">
                        <span className="device-icon"><DeviceKindIcon kind={peer.kind} /></span>
                        <div className="device-identity">
                          <strong dir="ltr">{peer.displayLabel}</strong>
                          <span dir="auto">{status.lastSyncedAt ? `Encrypted peer · Synced ${new Date(status.lastSyncedAt).toLocaleTimeString()}` : 'Encrypted peer · Online'}</span>
                        </div>
                        <SyncStatusPill status={status} compact />
                      </div>
                      <div className="device-card-footer" dir="ltr">AES-256-GCM · PBKDF2 · WebRTC</div>
                    </article>
                  ))}
                </div>
              );
            })()}
          </section>

          <section className="settings-group">
            <h2>Unpair / reset sync room</h2>
            <p className="settings-group-description" dir="auto">Disconnect this device without deleting local pages. Create a new room after unpairing if needed.</p>
            <div className="settings-actions-row"><button type="button" className={confirmUnpair ? 'danger-button' : 'secondary-button'} disabled={busy} onClick={() => void unpair()}><Unplug size={15} />{confirmUnpair ? 'Confirm unpair' : 'Unpair room'}</button></div>
          </section>
        </>
      )}
      <section className="settings-group">
        <button
          type="button"
          className="secondary-button p2p-network-toggle"
          aria-expanded={networkOpen}
          onClick={() => setNetworkOpen((open) => !open)}
        >
          {networkOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <Server size={15} />
          <span dir="auto">Network &amp; relay servers (Signaling / STUN / TURN)</span>
        </button>
        {networkOpen && (
          <div className="pairing-card p2p-network-card">
            <div className="pairing-details" style={{ width: '100%' }}>
              <label htmlFor="p2p-signaling-urls" dir="auto">Custom signaling servers (one wss:// URL per line)</label>
              <textarea
                id="p2p-signaling-urls"
                dir="ltr"
                value={signalingDraft}
                onChange={(event) => setSignalingDraft(event.target.value)}
                rows={2}
                placeholder={DEFAULT_SIGNALING_SERVERS[0]}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <small dir="auto">Leave blank to use default signaling (<code dir="ltr">{DEFAULT_SIGNALING_SERVERS[0]}</code>). Custom servers stay local to this device and are never included in pairing codes.</small>
              <label htmlFor="p2p-turn-url" dir="auto" style={{ marginTop: 8 }}>Optional STUN / TURN relay URL (for strict NAT / firewalls)</label>
              <input
                id="p2p-turn-url"
                className="p2p-network-input"
                dir="ltr"
                type="text"
                value={turnUrlDraft}
                onChange={(event) => setTurnUrlDraft(event.target.value)}
                placeholder="turn:relay.example.com:3478"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <div className="p2p-turn-creds-grid">
                <input
                  className="p2p-network-input"
                  dir="ltr"
                  type="text"
                  value={turnUserDraft}
                  onChange={(event) => setTurnUserDraft(event.target.value)}
                  placeholder="TURN username (optional)"
                  aria-label="TURN username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <input
                  className="p2p-network-input"
                  dir="ltr"
                  type="password"
                  value={turnPassDraft}
                  onChange={(event) => setTurnPassDraft(event.target.value)}
                  placeholder="TURN credential (optional)"
                  aria-label="TURN credential"
                  autoComplete="off"
                />
              </div>
              <small dir="auto">Default STUN servers (<code dir="ltr">{DEFAULT_STUN_SERVERS.join(', ')}</code>) remain active as fallback.</small>
              <div className="settings-actions-row">
                <button type="button" className="primary-button" disabled={busy} onClick={() => void saveNetworkConfig()}>Save servers</button>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void resetNetworkConfig()}>Reset defaults</button>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="settings-group">
        <div className="settings-info-card"><Check size={18} /><div><strong dir="auto">Chunked state-vector sync &amp; 16 MB file limit</strong><p dir="auto">Peers exchange encrypted state-vector diffs in 16 KB chunks so large workspaces sync reliably. Local attachments up to 16 MB sync automatically; files larger than 16 MB stay local on this device only.</p></div></div>
      </section>
    </>
  );
}
