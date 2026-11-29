export interface HistoryOperation {
  key?: string;
  time: number;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export class OperationHistory {
  private readonly undoStack: HistoryOperation[] = [];
  private readonly redoStack: HistoryOperation[] = [];

  constructor(private readonly limit = 100, private readonly coalesceMs = 900) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  record(operation: HistoryOperation): void {
    const last = this.undoStack.at(-1);
    if (operation.key && last?.key === operation.key && operation.time - last.time <= this.coalesceMs) {
      last.redo = operation.redo;
      last.time = operation.time;
    } else {
      this.undoStack.push(operation);
      if (this.undoStack.length > this.limit) this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  async undo(): Promise<boolean> {
    const operation = this.undoStack.pop();
    if (!operation) return false;
    try {
      await operation.undo();
      this.redoStack.push(operation);
      return true;
    } catch (error) {
      this.undoStack.push(operation);
      throw error;
    }
  }

  async redo(): Promise<boolean> {
    const operation = this.redoStack.pop();
    if (!operation) return false;
    try {
      await operation.redo();
      this.undoStack.push(operation);
      return true;
    } catch (error) {
      this.redoStack.push(operation);
      throw error;
    }
  }
}
