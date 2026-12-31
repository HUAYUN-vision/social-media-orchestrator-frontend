import { describe, it, expect } from 'vitest';

import { formatMessage, matches, renderText, localTime, type Rule } from './model';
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
      ['people', true, false],
      ['groups', false, true],
    ] as const) {
      expect(matches({ ...rule, scope }, 'private', '1', 'ОПТ?')).toBe(dm);
      expect(matches({ ...rule, scope }, 'group', '-2', 'ОПТ?')).toBe(group);
      expect(matches({ ...rule, scope }, 'post', '-2', 'опт')).toBe(false);
    }
    expect(matches({ ...rule, scope: 'people' }, 'private', '2', 'опт')).toBe(false);
    expect(matches({ ...rule, scope: 'groups' }, 'group', '-4', 'опт')).toBe(false);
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

it('formats template markup while treating Telegram values as literal text', () => {
  expect(
    formatMessage('🚀<blockquote><s>[sender.username]</s> <tg-spoiler>?</tg-spoiler></blockquote>', {
      'sender.username': '<b>',
    }),
  ).toEqual({
    text: '🚀<b> ?',
    entities: [
      { type: 'blockquote', offset: 2, length: 5 },
      { type: 'strikethrough', offset: 2, length: 3 },
      { type: 'spoiler', offset: 6, length: 1 },
    ],
  });
});

it('links a Telegram username to its profile', () => {
  expect(formatMessage('user [sender.username]!', { 'sender.username': 'hexxayout' })).toEqual({
    text: 'user @hexxayout!',
    entities: [{ type: 'text_link', offset: 5, length: 10, url: 'https://t.me/hexxayout' }],
  });
  expect(formatMessage('<b>@[sender.username]</b>', { 'sender.username': '@Hexxayout' })).toEqual({
    text: '@Hexxayout',
    entities: [
      { type: 'bold', offset: 0, length: 10 },
      { type: 'text_link', offset: 0, length: 10, url: 'https://t.me/Hexxayout' },
    ],
  });
  expect(formatMessage('[chat.username]', { 'chat.username': 'example_chat' })).toEqual({
    text: '@example_chat',
    entities: [{ type: 'text_link', offset: 0, length: 13, url: 'https://t.me/example_chat' }],
  });
  expect(formatMessage('[sender.username]', { 'sender.username': '' })).toEqual({ text: '', entities: [] });
  expect(formatMessage('[sender.username]', { 'sender.username': 'no' })).toEqual({ text: 'no', entities: [] });
  const filler = 'x'.repeat(4090);
  expect(formatMessage(filler + '[sender.username]', { 'sender.username': 'hexxayout' })).toEqual({
    text: filler + '@hexxa',
    entities: [],
  });
});

it('lets exclusions veto any positive keyword, including in whole-word and exclusion-only rules', () => {
  const filter = { ...rule, keywords: 'цена, тариф', excludeKeywords: 'не актуально, тест., тест' };
  const accepts = (text: string) => matches(filter, 'private', '1', text);
  expect(accepts('Какой ТАРИФ?')).toBe(true);
  expect(accepts('Цена НЕ АКТУАЛЬНО')).toBe(false);
  expect(accepts('Цена тестовая')).toBe(true);
  expect(matches({ ...filter, whole: false }, 'private', '1', 'цена тестовая')).toBe(false);
  expect(matches({ ...filter, keywords: '' }, 'private', '1', 'Здравствуйте')).toBe(true);
  expect(matches({ ...filter, keywords: '' }, 'private', '1', 'Тест!')).toBe(false);
});
