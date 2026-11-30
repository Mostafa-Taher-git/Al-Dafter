import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => {
  const handlers = new Map<string, Array<(value?: unknown) => void>>();
  return {
    handlers,
    quitAndInstall: vi.fn(),
    autoUpdater: {
      autoDownload: false,
      autoInstallOnAppQuit: true,
      autoRunAppAfterInstall: false,
      allowDowngrade: true,
      quitAndInstall: (...args: unknown[]) => mock.quitAndInstall(...args),
      on: (event: string, handler: (value?: unknown) => void) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      },
    },
  };
});

vi.mock('electron', () => ({
  app: { isPackaged: true, getVersion: () => '0.2.1' },
  BrowserWindow: { getAllWindows: () => [] },
}));

vi.mock('electron-updater', () => ({ default: { autoUpdater: mock.autoUpdater } }));

import { UpdateManager } from '../src/main/update-manager.js';

function emit(event: string): void {
  for (const handler of mock.handlers.get(event) ?? []) handler();
}

beforeEach(() => {
  mock.handlers.clear();
  mock.quitAndInstall.mockReset();
  mock.autoUpdater.autoDownload = false;
  mock.autoUpdater.autoInstallOnAppQuit = true;
});

describe('native update guardrails', () => {
  it('backs up SQLite immediately before installing a downloaded update', async () => {
    const order: string[] = [];
    const manager = new UpdateManager(() => {
      order.push('backup');
      return 'C:/mock/AL-Dafter/backups/test.sqlite';
    });
    mock.quitAndInstall.mockImplementation(() => { order.push('install'); });
    manager.initialize();
    emit('update-downloaded');
    await manager.install();
    expect(order).toEqual(['backup', 'install']);
    expect(mock.autoUpdater.autoInstallOnAppQuit).toBe(false);
    manager.dispose();
  });

  it('flushes the renderer before backup and serializes concurrent install requests', async () => {
    const order: string[] = [];
    let releaseFlush!: () => void;
    const flushGate = new Promise<void>((resolve) => { releaseFlush = resolve; });
    const prepare = vi.fn(async () => {
      order.push('flush');
      await flushGate;
      order.push('flushed');
    });
    const manager = new UpdateManager(() => {
      order.push('backup');
      return 'C:/mock/AL-Dafter/backups/test.sqlite';
    });
    mock.quitAndInstall.mockImplementation(() => { order.push('install'); });
    manager.initialize();
    emit('update-downloaded');
    const first = manager.install(prepare);
    const second = manager.install(prepare);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['flush']);
    releaseFlush();
    await Promise.all([first, second]);
    expect(order).toEqual(['flush', 'flushed', 'backup', 'install']);
    manager.dispose();
  });

  it('blocks installation when the pre-update backup fails', async () => {
    const manager = new UpdateManager(() => { throw new Error('Backup failed'); });
    manager.initialize();
    emit('update-downloaded');
    await expect(manager.install()).rejects.toThrow('Backup failed');
    expect(mock.quitAndInstall).not.toHaveBeenCalled();
    expect(manager.getStatus().error).toBe('Backup failed');
    manager.dispose();
  });
});
