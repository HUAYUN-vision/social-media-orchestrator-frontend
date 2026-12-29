import { describe, it, expect } from 'vitest';

import { matches, renderText, localTime, type Rule } from './model';
const rule: Rule = {
  name: 'test',
  enabled: true,
  account: '1',
  trigger: 'message',
  scope: 'all',
  keywords: 'опт, сколько стоит',
  whole: true,
  include: ['1', '-2'],
  exclude: ['-3'],
  time: '09:00',
  zone: 'UTC',
  weekdays: false,
  actions: [{ kind: 'reply', text: 'OK', target: '' }],
};
describe('Telegram rule matching', () => {
  it('distinguishes mixed conversations, groups, DMs and broadcasts', () => {
    for (const [scope, dm, group] of [
      ['all', true, true],
      ['private', true, false],
      ['group', false, true],
      ['selected', true, true],
    ] as const) {
      expect(matches({ ...rule, scope }, 'private', '1', 'ОПТ?')).toBe(dm);
      expect(matches({ ...rule, scope }, 'group', '-2', 'ОПТ?')).toBe(group);
      expect(matches({ ...rule, scope }, 'post', '-2', 'опт')).toBe(false);
    }
    expect(matches({ ...rule, scope: 'selected' }, 'private', '2', 'опт')).toBe(false);
    expect(matches({ ...rule, trigger: 'post' }, 'post', '-2', 'опт')).toBe(true);
  });
  it('honors exclusions and Cyrillic word boundaries', () => {
    expect(matches(rule, 'group', '-3', 'опт')).toBe(false);
    expect(matches(rule, 'private', '1', 'Оптика')).toBe(false);
    expect(matches(rule, 'private', '1', 'Сколько стоит?')).toBe(true);
  });
  it('uses the rule timezone and treats inserted text literally', () => {
    expect(localTime(new Date('2026-01-02T18:00Z'), 'Asia/Shanghai')).toEqual({
      date: '2026-01-03',
      time: '02:00',
      weekend: true,
    });
    expect(renderText('[message.text] [now()]', { 'message.text': '[now()]', 'now()': '02:00' })).toBe('[now()] 02:00');
  });
});
