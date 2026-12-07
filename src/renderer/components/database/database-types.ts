import type { DatabaseRowRecord } from '../../../shared/types.js';

/** A layout rule for one property (mirrors the database layoutJson contract). */
export interface LayoutPropertyRule {
  id: string;
  mode?: 'list' | 'pinned' | 'hidden';
  visibility: 'always' | 'hideWhenEmpty' | 'alwaysHide';
  pinned?: boolean;
  order: number;
}

/** One visual table section (group header + rows). */
export interface DatabaseRowGroup {
  key: string;
  label: string;
  rows: DatabaseRowRecord[];
}
