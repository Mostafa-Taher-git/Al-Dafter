import type { ALDafterApi } from '../shared/api.js';
import { localApi, prepareLocalApi } from './local-api.js';

const MUTATING_METHODS = new Set([
  'pages.create', 'pages.import', 'pages.update', 'pages.move', 'pages.trash', 'pages.restore', 'pages.delete', 'pages.emptyTrash',
  'blocks.flush', 'blocks.insert', 'blocks.update', 'blocks.move', 'blocks.delete',
  'databases.create', 'databases.setView', 'databases.updateColumns',
  'databaseRows.add', 'databaseRows.update', 'databaseRows.delete',
  'comments.add', 'comments.update', 'comments.resolve', 'comments.delete',
  'settings.set', 'settings.merge',
]);

function wrapMutations(base: ALDafterApi): ALDafterApi {
  const wrap = (target: object, path: string[]): object => Object.fromEntries(Object.entries(target).map(([property, value]) => {
    const methodPath = [...path, property];
    if (typeof value === 'function') {
      if (!MUTATING_METHODS.has(methodPath.join('.'))) return [property, value.bind(target)];
      return [property, (...args: unknown[]) => {
        const result = Reflect.apply(value, target, args);
        const notify = (): void => { window.dispatchEvent(new Event('al-dafter:local-mutation')); };
        if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
          return Promise.resolve(result).then((resolved) => { notify(); return resolved; });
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
  return window.alDafter ?? runtimeApi ?? localApi;
}

export let api = wrapMutations(getApi());
