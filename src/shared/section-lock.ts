import type { DatabaseRecord, PageRecord, SectionPasswordLock, SidebarGroup } from './types.js';

export const SECTION_LOCK_ITERATIONS = 100_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 1_000_000;
const MIN_PASSWORD_LEN = 4;
const MAX_PASSWORD_LEN = 256;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function deriveVerifier(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(password);
  const keyMaterial = await crypto.subtle.importKey('raw', encoded, 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    keyMaterial,
    256,
  );
  return new Uint8Array(bits);
}

/** Validate and hash a section password into a sync-safe verifier record (never stores plaintext). */
export async function hashSectionPassword(password: string, hint?: string): Promise<SectionPasswordLock> {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LEN) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LEN} characters.`);
  }
  if (password.length > MAX_PASSWORD_LEN) {
    throw new Error(`Password must be ${MAX_PASSWORD_LEN} characters or fewer.`);
  }
  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);
  const derived = await deriveVerifier(password, salt, SECTION_LOCK_ITERATIONS);
  const cleanHint = typeof hint === 'string' ? hint.trim().slice(0, 80) : '';
  return {
    salt: toHex(salt),
    hash: toHex(derived),
    iterations: SECTION_LOCK_ITERATIONS,
    ...(cleanHint ? { hint: cleanHint } : {}),
    updatedAt: Date.now(),
  };
}

/** Constant-time verification of a password against a synced SectionPasswordLock. */
export async function verifySectionPassword(password: string, lock: SectionPasswordLock): Promise<boolean> {
  if (typeof password !== 'string' || !password || password.length > MAX_PASSWORD_LEN) return false;
  const normalized = normalizeSectionPasswordLock(lock);
  if (!normalized) return false;
  const salt = fromHex(normalized.salt);
  const expected = fromHex(normalized.hash);
  if (!salt || !expected) return false;
  const actual = await deriveVerifier(password, salt, normalized.iterations);
  return constantTimeEqual(actual, expected);
}

/** Sanitize untrusted/synced SectionPasswordLock metadata. */
export function normalizeSectionPasswordLock(value: unknown): SectionPasswordLock | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  const salt = typeof candidate.salt === 'string' ? candidate.salt.trim().toLowerCase() : '';
  const hash = typeof candidate.hash === 'string' ? candidate.hash.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{32}$/.test(salt) || !/^[0-9a-f]{64}$/.test(hash)) return undefined;
  const rawIterations = typeof candidate.iterations === 'number' && Number.isSafeInteger(candidate.iterations)
    ? candidate.iterations
    : SECTION_LOCK_ITERATIONS;
  if (rawIterations < MIN_ITERATIONS || rawIterations > MAX_ITERATIONS) return undefined;
  const updatedAt = typeof candidate.updatedAt === 'number' && Number.isFinite(candidate.updatedAt) && candidate.updatedAt > 0
    ? Math.trunc(candidate.updatedAt)
    : 1;
  const hint = typeof candidate.hint === 'string' ? candidate.hint.trim().slice(0, 80) : '';
  return {
    salt,
    hash,
    iterations: rawIterations,
    ...(hint ? { hint } : {}),
    updatedAt,
  };
}

/** Walk `parentId` up to the top-level page ID (with cycle guard). */
export function findRootPageId(
  pageId: string,
  pages: ReadonlyArray<Pick<PageRecord, 'id' | 'parentId'>>,
): string {
  const byId = new Map<string, Pick<PageRecord, 'id' | 'parentId'>>();
  for (const page of pages) byId.set(page.id, page);
  const visited = new Set<string>();
  let current = pageId;
  while (true) {
    if (visited.has(current)) return current;
    visited.add(current);
    const record = byId.get(current);
    if (!record || !record.parentId) return current;
    current = record.parentId;
  }
}

/**
 * Enforce strict single-section exclusivity across all sidebar groups.
 * A page can NEVER belong to more than one section.
 * Fail-closed security priority: if a concurrent merge ever places the same
 * page in both a password-protected section and an unlocked section, the
 * password-protected section ALWAYS wins.
 */
export function dedupeSidebarGroups(groups: ReadonlyArray<SidebarGroup>): SidebarGroup[] {
  const claimed = new Set<string>();
  const keptIdsByGroup = new Map<string, string[]>();

  // Pass 1: password-protected sections claim their pages first (fail-closed).
  for (const group of groups) {
    if (!group.passwordLock) continue;
    const kept: string[] = [];
    for (const pageId of group.pageIds) {
      if (!pageId || claimed.has(pageId)) continue;
      claimed.add(pageId);
      kept.push(pageId);
    }
    keptIdsByGroup.set(group.id, kept);
  }

  // Pass 2: unlocked sections claim any remaining unclaimed pages.
  for (const group of groups) {
    if (group.passwordLock) continue;
    const kept: string[] = [];
    for (const pageId of group.pageIds) {
      if (!pageId || claimed.has(pageId)) continue;
      claimed.add(pageId);
      kept.push(pageId);
    }
    keptIdsByGroup.set(group.id, kept);
  }

  return groups.map((group) => ({
    ...group,
    pageIds: keptIdsByGroup.get(group.id) ?? [],
  }));
}

/**
 * Find the section containing `pageId` or any of its ancestors.
 * Checks password-protected sections first at every ancestor level (fail-closed),
 * then falls back to unlocked sections.
 */
export function findSectionForPage(
  pageId: string,
  pages: ReadonlyArray<Pick<PageRecord, 'id' | 'parentId'>>,
  groups: ReadonlyArray<SidebarGroup>,
): SidebarGroup | null {
  if (!pageId || groups.length === 0) return null;
  const byId = new Map<string, Pick<PageRecord, 'id' | 'parentId'>>();
  for (const page of pages) byId.set(page.id, page);
  const chain: string[] = [];
  const visited = new Set<string>();
  let current: string | null = pageId;
  while (current && !visited.has(current)) {
    visited.add(current);
    chain.push(current);
    current = byId.get(current)?.parentId ?? null;
  }
  for (const candidateId of chain) {
    const lockedMatch = groups.find((group) => Boolean(group.passwordLock) && group.pageIds.includes(candidateId));
    if (lockedMatch) return lockedMatch;
  }
  for (const candidateId of chain) {
    const match = groups.find((group) => group.pageIds.includes(candidateId));
    if (match) return match;
  }
  return null;
}

/** True when a section either has no password or has been unlocked for its current password version. */
export function isSectionUnlocked(
  group: SidebarGroup,
  unlockedSections: ReadonlyMap<string, number>,
): boolean {
  if (!group.passwordLock) return true;
  const expectedVersion = group.passwordLock.updatedAt;
  if (typeof expectedVersion !== 'number' || !Number.isFinite(expectedVersion)) return false;
  return unlockedSections.get(group.id) === expectedVersion;
}

/** Returns the locking section if `pageId` belongs to a currently-locked section, else `null`. */
export function getLockedSectionForPage(
  pageId: string,
  pages: ReadonlyArray<Pick<PageRecord, 'id' | 'parentId'>>,
  groups: ReadonlyArray<SidebarGroup>,
  unlockedSections: ReadonlyMap<string, number>,
): SidebarGroup | null {
  const section = findSectionForPage(pageId, pages, groups);
  if (!section || !section.passwordLock) return null;
  return isSectionUnlocked(section, unlockedSections) ? null : section;
}

/** Returns the locking section if a database is hosted on a page inside a currently-locked section. */
export function getLockedSectionForDatabase(
  database: Pick<DatabaseRecord, 'pageId'> | null | undefined,
  pages: ReadonlyArray<Pick<PageRecord, 'id' | 'parentId'>>,
  groups: ReadonlyArray<SidebarGroup>,
  unlockedSections: ReadonlyMap<string, number>,
): SidebarGroup | null {
  if (!database?.pageId) return null;
  return getLockedSectionForPage(database.pageId, pages, groups, unlockedSections);
}
