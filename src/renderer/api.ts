import type { ALDafterApi } from '../shared/api.js';
import { localApi, prepareLocalApi } from './local-api.js';

const NOTIFIED_MUTATIONS = new Set([
  'pages.create', 'pages.import', 'pages.update', 'pages.move', 'pages.trash', 'pages.restore', 'pages.delete', 'pages.emptyTrash',
  'blocks.flush', 'blocks.insert', 'blocks.update', 'blocks.move', 'blocks.delete',
  'databases.create', 'databases.update', 'databases.setView', 'databases.updateColumns', 'databases.delete',
  'databaseRows.add', 'databaseRows.attachPage', 'databaseRows.update', 'databaseRows.reorder', 'databaseRows.delete',
  'comments.add', 'comments.update', 'comments.resolve', 'comments.delete', 'comments.toggleReaction',
  'settings.set', 'settings.merge',
  'assets.putChunk', 'assets.delete',
  'backups.restore', 'backups.restoreSqliteFile',
]);
const TRACKED_MUTATIONS = new Set([...NOTIFIED_MUTATIONS, 'p2p.saveState', 'p2p.apply', 'p2p.markInitialized']);

const pendingMutations = new Set<Promise<unknown>>();

export async function waitForPendingMutations(): Promise<void> {
  while (pendingMutations.size > 0) {
    const results = await Promise.allSettled(Array.from(pendingMutations));
    const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
}

function wrapMutations(base: ALDafterApi): ALDafterApi {
  const wrap = (target: object, path: string[]): object => Object.fromEntries(Object.entries(target).map(([property, value]) => {
    const methodPath = [...path, property];
    if (typeof value === 'function') {
      if (!TRACKED_MUTATIONS.has(methodPath.join('.'))) return [property, value.bind(target)];
      return [property, (...args: unknown[]) => {
        const result = Reflect.apply(value, target, args);
        const notify = (): void => { if (NOTIFIED_MUTATIONS.has(methodPath.join('.'))) window.dispatchEvent(new Event('al-dafter:local-mutation')); };
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          const tracked = Promise.resolve(result).then((resolved) => { notify(); return resolved; }).finally(() => {
            pendingMutations.delete(tracked);
          });
          pendingMutations.add(tracked);
          return tracked;
        }
        notify();
        return result;
      }];
    }
    return [property, value && typeof value === 'object' ? wrap(value, methodPath) : value];
  }));
  return wrap(base, []) as ALDafterApi;
}

let runtimeApi: ALDafterApi | null = null;

export function setRuntimeApi(next: ALDafterApi): void {
  runtimeApi = wrapMutations(next);
  api = runtimeApi;
}

export async function prepareRuntimeApi(): Promise<ALDafterApi> {
  if (window.alDafter) return api;
  const local = await prepareLocalApi();
  setRuntimeApi(local);
  return api;
}

export function getApi(): ALDafterApi {
  return (typeof window !== 'undefined' ? window.alDafter : undefined) ?? runtimeApi ?? localApi;
}

export let api = wrapMutations(getApi());
