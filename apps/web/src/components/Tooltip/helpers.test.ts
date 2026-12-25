import { describe, expect, it } from 'vitest';
import { NO_TIP, nextTip, tip, type TipEvent, type TipState } from './helpers';

const run = (events: TipEvent<string>[], from: TipState<string> = NO_TIP) =>
  events.reduce(nextTip<string>, from);
const enter = (anchor: string, by: 'pointer' | 'focus' = 'pointer') =>
  ({ type: 'enter', by, anchor, text: `about ${anchor}` }) as const;
const delayed = { type: 'delayed' } as const;
const dismiss = { type: 'dismiss' } as const;

describe('nextTip', () => {
  it('opens after the delay, and not without an element', () => {
    expect(run([enter('a')])).toMatchObject({ anchor: 'a', text: 'about a', phase: 'waiting' });
    expect(run([enter('a'), delayed]).phase).toBe('open');
    expect(run([delayed])).toBe(NO_TIP);
  });

  it('stays open and follows the text while its element is entered', () => {
    const open = run([enter('a'), delayed]);
    expect(run([{ type: 'text', text: 'new' }], open)).toEqual({ ...open, text: 'new' });
    expect(run([{ type: 'text', text: 'about a' }, enter('a')], open)).toBe(open);
  });

  it('closes when the element loses its text', () => {
    expect(run([enter('a'), delayed, { type: 'text', text: '' }])).toBe(NO_TIP);
  });

  it('shows the next element at once while open, and after the delay otherwise', () => {
    expect(run([enter('a'), delayed, enter('b')])).toMatchObject({
      text: 'about b',
      phase: 'open',
    });
    expect(run([enter('a'), delayed, dismiss, enter('b')])).toMatchObject({
      text: 'about b',
      phase: 'waiting',
    });
  });

  it('stays dismissed until another element is entered', () => {
    expect(run([enter('a'), delayed, dismiss, enter('a'), delayed]).phase).toBe('dismissed');
  });

  it('is closed only by what opened it', () => {
    const focused = run([enter('a', 'focus'), delayed]);
    expect(run([{ type: 'leave', by: 'pointer' }], focused)).toBe(focused);
    expect(run([{ type: 'leave', by: 'focus' }], focused)).toBe(NO_TIP);
  });
});

it('describes an element for the tooltip and for a screen reader', () => {
  expect(tip('why')).toEqual({ 'data-tip': 'why', 'aria-description': 'why' });
});
