import { describe, expect, it } from 'vitest';
import { appLinkFiles, invitePathOf, normalizeFingerprint, readAppLinkSettings } from '../src';

const FP = '14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5';

describe('links that open the phone app (D52)', () => {
  it('reads fingerprints in any common spelling', () => {
    expect(normalizeFingerprint(FP.toLowerCase())).toBe(FP);
    expect(normalizeFingerprint(FP.replace(/:/g, ''))).toBe(FP);
    expect(normalizeFingerprint('AB:CD')).toBeNull();
  });

  it('makes no file before the owner gives the values', () => {
    const { settings, problems } = readAppLinkSettings({});
    expect(problems).toEqual([]);
    expect(settings.appId).toBe('com.lebanese400.app');
    expect(appLinkFiles(settings)).toEqual({});
  });

  it('makes assetlinks.json for every Android signing key', () => {
    const { settings, problems } = readAppLinkSettings({ ANDROID_CERT_SHA256: `${FP}, ${FP.toLowerCase()} ,${'AA'.repeat(32)}` });
    expect(problems).toEqual([]);
    const files = appLinkFiles(settings);
    expect(Object.keys(files)).toEqual(['.well-known/assetlinks.json']);
    const json = JSON.parse(files['.well-known/assetlinks.json']!);
    expect(json[0].relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(json[0].target.package_name).toBe('com.lebanese400.app');
    expect(json[0].target.sha256_cert_fingerprints).toEqual([FP, Array(32).fill('AA').join(':')]);
  });

  it('makes apple-app-site-association for the invitation paths only', () => {
    const { settings } = readAppLinkSettings({ APPLE_TEAM_ID: 'abcde12345', APP_ID: 'com.example.cards' });
    const json = JSON.parse(appLinkFiles(settings)['.well-known/apple-app-site-association']!);
    expect(json.applinks.details[0].appIDs).toEqual(['ABCDE12345.com.example.cards']);
    expect(json.applinks.details[0].components.map((c: { '/': string }) => c['/'])).toEqual(['/join/*', '/watch/*']);
  });

  it('reports values that are not well formed and leaves them out', () => {
    const { settings, problems } = readAppLinkSettings({ APPLE_TEAM_ID: 'TEAM', ANDROID_CERT_SHA256: 'not-a-key', APP_ID: 'nodots' });
    expect(problems).toHaveLength(3);
    expect(settings.appleTeamId).toBeNull();
    expect(settings.androidSha256).toEqual([]);
  });

  it('knows an invitation on our web address', () => {
    expect(invitePathOf('https://play.example.com/join/k7qx2m', 'play.example.com')).toBe('/join/K7QX2M');
    expect(invitePathOf('https://play.example.com/watch/K7QX2M', 'play.example.com')).toBe('/watch/K7QX2M');
    expect(invitePathOf('https://play.example.com/u/sami', 'play.example.com')).toBeNull();
    expect(invitePathOf('https://other.example.com/join/K7QX2M', 'play.example.com')).toBeNull();
    expect(invitePathOf('lebanese400://join/K7QX2M', 'play.example.com')).toBeNull();
    expect(invitePathOf('not a link', 'play.example.com')).toBeNull();
  });
});
