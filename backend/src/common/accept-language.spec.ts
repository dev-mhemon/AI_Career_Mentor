import {
  isBanglaAcceptLanguage,
  resolveBinaryUiLanguage,
  resolveContentLanguage,
} from './accept-language.js';
import { resolvePreferredLanguage } from '../roadmap/services/roadmap.service.js';

describe('RFC 9110 Accept-Language resolution', () => {
  describe('resolveContentLanguage / resolvePreferredLanguage', () => {
    it('resolves weighted multi-value headers by highest supported q-value', () => {
      expect(resolveContentLanguage('en-US,en;q=0.9,bn;q=0.8')).toBe('en');
      expect(resolveContentLanguage('bn-BD,bn;q=0.9,en;q=0.8')).toBe('bn');
      expect(resolveContentLanguage('en;q=0.8, bn-BD;q=0.9')).toBe('bn');
      expect(resolveContentLanguage('bn,en;q=0.8')).toBe('bn');
      expect(resolvePreferredLanguage('en-US,en;q=0.9,bn;q=0.8')).toBe('en');
      expect(resolvePreferredLanguage('bn-BD,bn;q=0.9,en;q=0.8')).toBe('bn');
    });

    it('rejects q <= 0 entries rather than treating them as preferred', () => {
      expect(resolveContentLanguage('en-US,bn;q=0')).toBe('en');
      expect(resolveContentLanguage('bn;q=0,en;q=0.5')).toBe('en');
      expect(resolveContentLanguage('en;q=0,bn;q=0.5')).toBe('bn');
      expect(resolveContentLanguage('bn;q=0.,en;q=0.8')).toBe('en');
      expect(resolveContentLanguage('bn;q=1.,en;q=0.8')).toBe('bn');
      expect(resolveContentLanguage('bn;q=0,fr;q=1')).toBe('en');
    });

    it('ignores unsupported tags and picks the highest supported language', () => {
      expect(resolveContentLanguage('fr;q=1,bn;q=0.9,en;q=0.8')).toBe('bn');
      expect(resolveContentLanguage('fr-FR,de;q=0.9,bn-BD;q=0.7')).toBe('bn');
      expect(resolveContentLanguage('*,bn;q=0.8')).toBe('bn');
      expect(resolveContentLanguage('fr;q=1,de;q=0.9')).toBe('en');
      expect(resolveContentLanguage('bnt-US')).toBe('en');
    });

    it('uses left-to-right tie-breaking when supported tags share equal q-values', () => {
      expect(resolveContentLanguage('bn,en')).toBe('bn');
      expect(resolveContentLanguage('en,bn')).toBe('en');
      expect(resolveContentLanguage('bn-BD;q=0.8,en-US;q=0.8')).toBe('bn');
      expect(resolveContentLanguage('en-US;q=0.8,bn-BD;q=0.8')).toBe('en');
    });

    it('supports explicit mixed token with standard q-value precedence', () => {
      expect(resolveContentLanguage('mixed')).toBe('mixed');
      expect(resolveContentLanguage('mixed,en;q=0.8')).toBe('mixed');
      expect(resolveContentLanguage('en-US;q=0.8,mixed;q=0.9')).toBe('mixed');
      expect(resolveContentLanguage('en-US;q=0.9,mixed;q=0.5')).toBe('en');
      expect(resolveContentLanguage('mixed;q=0,bn;q=0.7')).toBe('bn');
      expect(resolvePreferredLanguage('mixed')).toBe('mixed');
    });

    it('rejects malformed tags and q-values and defaults cleanly on empty or array inputs', () => {
      expect(resolveContentLanguage('bn-;q=1,en;q=0.9')).toBe('en');
      expect(resolveContentLanguage('-bn;q=1,en;q=0.9')).toBe('en');
      expect(resolveContentLanguage('bn--BD;q=1,en;q=0.9')).toBe('en');
      expect(resolveContentLanguage('bn;q=invalid')).toBe('en');
      expect(resolveContentLanguage('bn;q=1.5,en;q=0.5')).toBe('en');
      expect(resolveContentLanguage('bn;q=0.9;q=0.8,en;q=0.5')).toBe('en');
      expect(resolveContentLanguage('')).toBe('en');
      expect(resolveContentLanguage('   ')).toBe('en');
      expect(resolveContentLanguage(undefined)).toBe('en');
      expect(resolveContentLanguage([])).toBe('en');
      expect(resolveContentLanguage(['en-US,en;q=0.9', 'bn;q=0.8'])).toBe('en');
      expect(resolveContentLanguage(['fr;q=1', 'bn-BD;q=0.9'])).toBe('bn');
    });
  });

  describe('resolveBinaryUiLanguage / isBanglaAcceptLanguage', () => {
    it('resolves strictly to bn or en and ignores unsupported or mixed tokens', () => {
      expect(resolveBinaryUiLanguage('en-US,en;q=0.9,bn;q=0.8')).toBe('en');
      expect(resolveBinaryUiLanguage('bn-BD,bn;q=0.9,en;q=0.8')).toBe('bn');
      expect(resolveBinaryUiLanguage('en-US,bn;q=0')).toBe('en');
      expect(resolveBinaryUiLanguage('fr;q=1,bn;q=0.9,en;q=0.8')).toBe('bn');
      expect(resolveBinaryUiLanguage('mixed')).toBe('en');
      expect(resolveBinaryUiLanguage('mixed,bn;q=0.8')).toBe('bn');
      expect(isBanglaAcceptLanguage('fr;q=1,bn;q=0.9,en;q=0.8')).toBe(true);
      expect(isBanglaAcceptLanguage('en-US,en;q=0.9,bn;q=0.8')).toBe(false);
    });
  });
});
