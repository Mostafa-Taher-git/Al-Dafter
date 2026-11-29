import type { ALDafterApi } from '../shared/api.js';

declare global {
  interface Window {
    alDafter: ALDafterApi;
  }
}

export {};
