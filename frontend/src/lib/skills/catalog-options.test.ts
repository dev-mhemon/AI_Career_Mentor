import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APPROVED_SKILL_CATALOG_OPTIONS } from './catalog-options';

function parseSeededSkills(sql: string): Map<string, string> {
  const skillsSection = sql.split('WITH inserted_aliases AS')[0] ?? sql;
  const seeded = new Map<string, string>();
  const rowRegex = /\(\s*'([a-z0-9-]+)'\s*,\s*'([^']+)'\s*,\s*'([a-z0-9-]+)'\s*,/g;
  for (const match of skillsSection.matchAll(rowRegex)) {
    seeded.set(match[1], match[2]);
  }
  return seeded;
}

describe('APPROVED_SKILL_CATALOG_OPTIONS alignment with 025_seed_skills_catalog.sql', () => {
  it('matches every seeded approved skill slug and canonical name 1:1', () => {
    const migrationPath = path.resolve(
      process.cwd(),
      '../supabase/migrations/025_seed_skills_catalog.sql',
    );
    const sql = readFileSync(migrationPath, 'utf8');
    const seededSkills = parseSeededSkills(sql);

    expect(seededSkills.size).toBe(45);

    const optionIds = APPROVED_SKILL_CATALOG_OPTIONS.map((option) => option.id);
    expect(new Set(optionIds).size).toBe(optionIds.length);
    expect([...optionIds].sort()).toEqual([...seededSkills.keys()].sort());

    for (const option of APPROVED_SKILL_CATALOG_OPTIONS) {
      expect(seededSkills.get(option.id)).toBe(option.label);
    }

    expect(seededSkills.get('react')).toBe('React');
  });
});
