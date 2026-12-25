import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { fromBase64 } from './base64';
import { appPathFor, isSignInReturn } from './links';

describe('the sign-in return link (D49)', () => {
  it('is recognised in the app, in Expo Go and as a path', () => {
    expect(isSignInReturn('lebanese400://auth/callback?code=abc')).toBe(true);
    expect(isSignInReturn('lebanese400://auth/callback')).toBe(true);
    expect(isSignInReturn('exp://192.168.1.5:8081/--/auth/callback?code=abc')).toBe(true);
    expect(isSignInReturn('/auth/callback?code=abc')).toBe(true);
  });

  it('other links still open their screens', () => {
    expect(isSignInReturn('lebanese400://join/ABC123')).toBe(false);
    expect(isSignInReturn('lebanese400://auth/reset?code=abc')).toBe(false);
    expect(isSignInReturn('lebanese400://auth/callbacks')).toBe(false);
    expect(isSignInReturn('/u/auth_callback')).toBe(false);
  });
});

describe('photo bytes from base64 (phones have no atob)', () => {
  it('matches Node for every length', () => {
    for (let len = 0; len < 40; len++) {
      const bytes = randomBytes(len);
      expect(Buffer.from(fromBase64(bytes.toString('base64')))).toEqual(bytes);
    }
  });

  it('ignores line breaks in long base64', () => {
    const bytes = randomBytes(300);
    const wrapped = bytes.toString('base64').replace(/(.{76})/g, '$1\n');
    expect(Buffer.from(fromBase64(wrapped))).toEqual(bytes);
  });
});

describe('links from outside (D52)', () => {
  const host = 'play.example.com';
  const open = (link: string) => appPathFor(link, host);

  it('an invitation on the web address opens that room in the app', () => {
    expect(open('https://play.example.com/join/K7QX2M')).toBe('/join/K7QX2M');
    expect(open('https://play.example.com/watch/k7qx2m/')).toBe('/watch/K7QX2M');
    expect(open('https://PLAY.example.com/join/K7QX2M?utm=wa')).toBe('/join/K7QX2M');
  });

  it('other web addresses open home', () => {
    expect(open('https://play.example.com/')).toBe('/');
    expect(open('https://play.example.com/join/')).toBe('/');
    expect(open('https://evil.example.net/join/K7QX2M')).toBe('/');
    expect(appPathFor('https://play.example.com/join/K7QX2M', null)).toBe('/');
  });

  it('app links and paths keep their own screen', () => {
    expect(open('lebanese400://join/K7QX2M')).toBe('lebanese400://join/K7QX2M');
    expect(open('/watch/K7QX2M')).toBe('/watch/K7QX2M');
  });
});
