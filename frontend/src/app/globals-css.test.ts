// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import tailwindPostcss from '@tailwindcss/postcss';
import { describe, expect, it } from 'vitest';

const FRONTEND_ROOT = path.resolve(__dirname, '../..');
const GLOBALS_CSS_PATH = path.join(FRONTEND_ROOT, 'src/app/globals.css');

describe('globals.css Tailwind CSS v4 compilation & safe-area integrity', () => {
  it('scopes Tailwind v4 source scanning to src/ so project-root build caches (.next-*/.sst) are never scanned', () => {
    const source = fs.readFileSync(GLOBALS_CSS_PATH, 'utf8');
    expect(source).toMatch(/@import\s+["']tailwindcss["']\s+source\(["']\.\.\/["']\);/);
  });

  it('compiles through @tailwindcss/postcss with zero ASCII control or replacement characters and preserves env(safe-area-inset-bottom)', async () => {
    const source = fs.readFileSync(GLOBALS_CSS_PATH, 'utf8');
    const result = await postcss([tailwindPostcss({ base: FRONTEND_ROOT })]).process(
      source,
      { from: GLOBALS_CSS_PATH },
    );

    // Must not emit raw ASCII control bytes (e.g. U+0019, U+001A) or Unicode replacement chars
    expect(result.css).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/);

    // Mobile BottomNavigation safe-area padding utility must compile cleanly
    expect(result.css).toContain('.pb-\\[env\\(safe-area-inset-bottom\\)\\]');
    expect(result.css).toContain('padding-bottom: env(safe-area-inset-bottom)');
  });

  it('prevents unignored project-root .sst binary cache files from contaminating generated CSS', async () => {
    const source = fs.readFileSync(GLOBALS_CSS_PATH, 'utf8');
    const unscopedSource = source.replace(
      /@import\s+["']tailwindcss["']\s+source\(["']\.\.\/["']\);/,
      '@import "tailwindcss";',
    );
    const probeDir = fs.mkdtempSync(path.join(FRONTEND_ROOT, 'sst-probe-'));
    const probeFile = path.join(probeDir, '000001.sst');
    const binaryPayload = Buffer.concat([
      Buffer.from('pb-[12px\x19] content-["\x1a"] text-[\x07red] '),
      Buffer.from([
        0x63, 0x6f, 0x6e, 0x74, 0x65, 0x6e, 0x74, 0x2d, 0x5b, 0x27, 0xff, 0xfe,
        0x27, 0x5d, 0x20,
      ]),
    ]);
    fs.writeFileSync(probeFile, binaryPayload);

    try {
      const unscopedResult = await postcss([
        tailwindPostcss({ base: FRONTEND_ROOT }),
      ]).process(unscopedSource, { from: GLOBALS_CSS_PATH });
      expect(unscopedResult.css).toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f]/);
      expect(unscopedResult.css).toMatch(/\ufffd/);

      const scopedResult = await postcss([
        tailwindPostcss({ base: FRONTEND_ROOT }),
      ]).process(source, { from: GLOBALS_CSS_PATH });
      expect(scopedResult.css).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffd]/);
      expect(scopedResult.css).toContain(
        '.pb-\\[env\\(safe-area-inset-bottom\\)\\]',
      );
      expect(scopedResult.css).toContain(
        'padding-bottom: env(safe-area-inset-bottom)',
      );
    } finally {
      fs.rmSync(probeDir, { recursive: true, force: true });
    }
  });
});
