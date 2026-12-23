import { expect, it } from 'vitest';
import { LAYOUTS } from '../../src/content/layouts.ts';
import { validateDigger } from './rules.ts';

it('validateDigger rejects a thin diagonal tap hull with a wide bounding box', () => {
  const layout = LAYOUTS.digger;
  const pile = [{ x: 100, y: 300 }, { x: 280, y: 480 }, { x: 290, y: 470 }, { x: 110, y: 290 }];
  expect(validateDigger(layout)).toEqual([]);
  expect(validateDigger({ ...layout, hits: { ...layout.hits, pile } })).toEqual([
    'hit "pile": minimum width 14.1 px is under 110',
  ]);
});
