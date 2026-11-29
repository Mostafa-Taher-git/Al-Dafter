import type { ALDafterApi } from '../shared/api.js';
import { localApi, prepareLocalApi } from './local-api.js';

let runtimeApi: ALDafterApi | null = null;

export function setRuntimeApi(next: ALDafterApi): void {
  runtimeApi = next;
}

export async function prepareRuntimeApi(): Promise<ALDafterApi> {
  if (window.alDafter) return window.alDafter;
  const local = await prepareLocalApi();
  setRuntimeApi(local);
  return local;
}

export function getApi(): ALDafterApi {
  return window.alDafter ?? runtimeApi ?? localApi;
}

export let api = getApi();
