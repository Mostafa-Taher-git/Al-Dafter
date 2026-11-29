import { describe, expect, it } from 'vitest';
import { OperationHistory } from '../src/renderer/history.js';

describe('operation history', () => {
  it('coalesces adjacent edits and preserves the original inverse', async () => {
    const history = new OperationHistory();
    const values: string[] = [];
    history.record({ key: 'edit:1', time: 1, undo: async () => { values.push('undo-first'); }, redo: async () => { values.push('redo-first'); } });
    history.record({ key: 'edit:1', time: 2, undo: async () => { values.push('wrong'); }, redo: async () => { values.push('redo-second'); } });
    expect(await history.undo()).toBe(true);
    expect(values).toEqual(['undo-first']);
    expect(await history.redo()).toBe(true);
    expect(values).toEqual(['undo-first', 'redo-second']);
  });

  it('restores stacks when an operation fails', async () => {
    const history = new OperationHistory();
    history.record({ time: 1, undo: async () => { throw new Error('failed'); }, redo: async () => undefined });
    await expect(history.undo()).rejects.toThrow('failed');
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);
  });
});
