import { useState } from 'react';
import {
  DeleteLinkButton,
  EditLinkButton,
  LinkToolbar,
  useComponentsContext,
  type LinkToolbarProps,
} from '@blocknote/react';
import { Check, Copy, ExternalLink, FileText } from 'lucide-react';
import { api } from '../../api';
import { useEditorUI } from './editor-context.js';

const BARE_HOST_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)+(?:[/?#].*)?$/i;

/** Extract an internal AL-Dafter page ID from `#page=<id>` or same-app hash links. */
export function extractInternalPageId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const direct = trimmed.match(/^#page=([^&#]+)$/i);
  if (direct?.[1]) {
    try { return decodeURIComponent(direct[1]); } catch { return direct[1]; }
  }
  try {
    const parsed = new URL(trimmed, window.location.href);
    const sameApp = parsed.origin === window.location.origin
      || (parsed.protocol === 'file:' && window.location.protocol === 'file:');
    if (sameApp) {
      const hashMatch = parsed.hash.match(/^#page=([^&#]+)$/i);
      if (hashMatch?.[1]) {
        try { return decodeURIComponent(hashMatch[1]); } catch { return hashMatch[1]; }
      }
    }
  } catch {
    // Non-URL input falls through cleanly.
  }
  return null;
}

/** Normalize safe external web/email URLs (`http:`, `https:`, `mailto:`); blocks unsafe schemes. */
export function normalizeExternalLinkUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^(javascript|vbscript|data|file):/i.test(trimmed)) return null;
  const candidate = /^(https?:\/\/|mailto:)/i.test(trimmed)
    ? trimmed
    : BARE_HOST_RE.test(trimmed)
      ? `https://${trimmed}`
      : null;
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Custom BlockNote link toolbar for AL-Dafter:
 * replaces BlockNote's broken "Open in new tab" (`window.open` is denied in Electron)
 * with "Open in browser" (`api.openExternal`) or "Open page" for internal `#page=` links,
 * plus a convenient "Copy link" button.
 */
export function EditorLinkToolbar(props: LinkToolbarProps): React.ReactElement {
  const Components = useComponentsContext()!;
  const ui = useEditorUI();
  const [copied, setCopied] = useState(false);

  const rawUrl = (props.url ?? '').trim();
  const internalPageId = extractInternalPageId(rawUrl);
  const externalHref = !internalPageId ? normalizeExternalLinkUrl(rawUrl) : null;
  const openLabel = internalPageId ? 'Open page' : 'Open in browser';

  const handleOpen = (): void => {
    if (internalPageId) {
      ui.onOpenPage(internalPageId);
      props.setToolbarOpen?.(false);
      return;
    }
    if (!externalHref) {
      ui.onError('Only web or email links can be opened.');
      return;
    }
    void api.openExternal(externalHref).catch((error) => {
      ui.onError(error instanceof Error ? error.message : String(error));
    });
    props.setToolbarOpen?.(false);
  };

  const handleCopy = (): void => {
    const value = externalHref ?? rawUrl;
    if (!value) return;
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    }).catch(() => undefined);
  };

  return (
    <LinkToolbar {...props}>
      <EditLinkButton
        url={props.url}
        text={props.text}
        range={props.range}
        setToolbarOpen={props.setToolbarOpen}
        setToolbarPositionFrozen={props.setToolbarPositionFrozen}
      />
      <Components.LinkToolbar.Button
        className="bn-button"
        mainTooltip={openLabel}
        label={openLabel}
        isSelected={false}
        onClick={handleOpen}
        icon={internalPageId ? <FileText size={15} /> : <ExternalLink size={15} />}
      />
      <Components.LinkToolbar.Button
        className="bn-button"
        mainTooltip={copied ? 'Copied link' : 'Copy link'}
        label={copied ? 'Copied link' : 'Copy link'}
        isSelected={false}
        onClick={handleCopy}
        icon={copied ? <Check size={15} /> : <Copy size={15} />}
      />
      <DeleteLinkButton range={props.range} setToolbarOpen={props.setToolbarOpen} />
    </LinkToolbar>
  );
}
