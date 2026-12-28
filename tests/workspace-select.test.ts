import { createElement, Fragment } from 'react';
import { describe, expect, it } from 'vitest';
import { readOptions } from '../src/renderer/components/WorkspaceSelect.js';

describe('WorkspaceSelect option labels', () => {
  it('joins array children instead of falling back to the raw value', () => {
    const options = readOptions(createElement('option', { value: 'row:abc' }, 'Calculus I', ' (row)'));
    expect(options).toEqual([{ value: 'row:abc', label: 'Calculus I (row)', disabled: false }]);
  });

  it('keeps number children and flattens fragments', () => {
    const options = readOptions(createElement(Fragment, null,
      createElement('option', { value: 'a' }, 'Alpha'),
      createElement('option', { value: 'b' }, 42),
    ));
    expect(options.map((option) => option.label)).toEqual(['Alpha', '42']);
  });

  it('keeps empty-value options with their label', () => {
    expect(readOptions(createElement('option', { value: '' }, 'None'))[0]).toMatchObject({ value: '', label: 'None' });
  });
});
