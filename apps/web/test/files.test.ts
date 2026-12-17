import { describe, expect, it } from 'vitest';
import type { FileState } from '../src/lib/api/types.ts';
import { ApiError } from '../src/lib/api/client.ts';
import { fileDeleted, fileKind, fileStanding, formatSize, TEXT_LIMIT } from '../src/lib/files.ts';
import { textOpening } from '../src/lib/text-opening.ts';

// A stored file on the web (an artifact, evidence, a report, an attachment): how it is looked at by
// its type, how it stands on its device, its size, and the start of a text file.

describe('文件按类型怎么看', () => {
  it('图片（含 SVG）看缩略图、点开放大；文本、日志和 CSV 在页面里看；HTML 在隔离的框里打开；PDF 在新标签页打开；别的只能下载', () => {
    for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'])
      expect(fileKind(mime)).toBe('image');
    for (const mime of ['text/plain', 'text/markdown', 'application/json', 'text/plain; charset=utf-8', 'text/csv'])
      expect(fileKind(mime)).toBe('text');
    expect(fileKind('text/html')).toBe('page');
    expect(fileKind('text/html; charset=utf-8')).toBe('page');
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(fileKind('application/zip')).toBe('other');
  });

  it('diff（Coordinator 的文件才有这个类型）在页面里当文本看', () => {
    expect(fileKind('text/x-diff')).toBe('text');
  });

  it('存了内容的文件照存的显示，不问设备；没存的按设备上的现状：读取中、没变、改过、不在、离线、读不出', () => {
    const stored = { stored: true };
    const remote = { stored: false };
    const state = (value: FileState['state']): FileState => ({
      state: value,
      size: null,
      modifiedAt: null,
    });
    expect(fileStanding(stored, undefined)).toBe('shown');
    expect(fileStanding(remote, undefined)).toBe('reading');
    expect(fileStanding(remote, state('stored'))).toBe('shown');
    expect(fileStanding(remote, state('same'))).toBe('shown');
    expect(fileStanding(remote, state('changed'))).toBe('changed');
    expect(fileStanding(remote, state('gone'))).toBe('gone');
    expect(fileStanding(remote, state('offline'))).toBe('offline');
    expect(fileStanding(remote, state('unreadable'))).toBe('unreadable');
    // A state the web does not know: it cannot say the file is there.
    expect(fileStanding(remote, { ...state('same'), state: 'later' as FileState['state'] })).toBe('unreadable');
  });

  it('文件的大小：字节、KB、MB 都按 1024 算，十以下留一位小数', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(1023)).toBe('1023 B');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(48_213)).toBe('47 KB');
    expect(formatSize(1024 * 1024)).toBe('1 MB');
    expect(formatSize(1_300_000)).toBe('1.2 MB');
    expect(formatSize(10 * 1024 * 1024)).toBe('10 MB');
  });
});

describe('读文件时文件已经删除（kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md）', () => {
  it('404 not_found 是删掉了：交它的那一批产物、会话或 plan 被删了', () => {
    expect(fileDeleted(new ApiError(404, 'not_found', '文件不存在'))).toBe(true);
  });

  it('别的失败照常是故障', () => {
    expect(fileDeleted(new ApiError(404, 'route_not_found', '接口不存在'))).toBe(false);
    expect(fileDeleted(new ApiError(503, 'device_offline', '设备离线'))).toBe(false);
    expect(fileDeleted(new Error('not_found'))).toBe(false);
    expect(fileDeleted(null)).toBe(false);
  });
});

describe('文本文件的开头', () => {
  const encode = (text: string) => new TextEncoder().encode(text);

  it('只显示开头 1 MB（按 1024² 字节）', () => {
    expect(TEXT_LIMIT).toBe(1024 * 1024);
  });

  it('不超过上限：全部，原样（BOM、换行、行尾空白都在）', () => {
    expect(textOpening(encode('﻿第一行  \r\n第二行\n'), 100)).toEqual({
      text: '﻿第一行  \r\n第二行\n',
      cut: false,
    });
  });

  it('超过上限：截在上限以内，截断的半个字符不要，标明后面还有', () => {
    // 「日」is three bytes: the limit falls inside the second one.
    expect(textOpening(encode('ab日日'), 6)).toEqual({ text: 'ab日', cut: true });
    expect(textOpening(encode('ab日日'), 5)).toEqual({ text: 'ab日', cut: true });
    expect(textOpening(encode('ab日日'), 8)).toEqual({ text: 'ab日日', cut: false });
  });
});
