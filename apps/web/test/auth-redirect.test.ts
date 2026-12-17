import { describe, expect, it } from 'vitest';
import { formatWait, loginPathFor, nextPathFrom } from '../src/lib/auth-redirect.ts';

describe('登录后回到原来要去的页面', () => {
  it('跳到登录页时记下原来的地址，包括查询参数', () => {
    expect(loginPathFor({ pathname: '/issues/iss_1', search: '?tab=log' })).toBe(
      '/login?next=%2Fissues%2Fiss_1%3Ftab%3Dlog',
    );
  });

  it('本来就在登录页时不再套一层', () => {
    expect(loginPathFor({ pathname: '/login', search: '?next=%2Fprojects' })).toBe('/login?next=%2Fprojects');
  });

  it('首页不需要记下', () => {
    expect(loginPathFor({ pathname: '/', search: '' })).toBe('/login');
  });

  it('登录后回到 next 指定的页面', () => {
    expect(nextPathFrom('?next=%2Fissues%2Fiss_1%3Ftab%3Dlog')).toBe('/issues/iss_1?tab=log');
  });

  it('没有 next 时回到首页', () => {
    expect(nextPathFrom('')).toBe('/');
  });

  it('next 指向别的网站时不跟着走', () => {
    expect(nextPathFrom('?next=https%3A%2F%2Fevil.example')).toBe('/');
    expect(nextPathFrom('?next=%2F%2Fevil.example')).toBe('/');
    expect(nextPathFrom('?next=%2F%5Cevil.example')).toBe('/');
  });

  it('next 指回登录页时回到首页', () => {
    expect(nextPathFrom('?next=%2Flogin')).toBe('/');
  });
});

describe('登录被锁定时还要等多久', () => {
  it('不到一分钟时显示秒数', () => {
    expect(formatWait(45)).toBe('45 秒');
  });

  it('整分钟时只显示分钟', () => {
    expect(formatWait(600)).toBe('10 分钟');
  });

  it('超过一分钟时显示分和秒', () => {
    expect(formatWait(541)).toBe('9 分 1 秒');
  });

  it('等待结束或没有给出时间时为空', () => {
    expect(formatWait(0)).toBe('');
    expect(formatWait(undefined)).toBe('');
  });
});
