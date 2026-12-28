#!/usr/bin/env python3
"""Verify immutable handoff and exact integrated SQL; never rewrite a manifest."""
import hashlib,json,pathlib
root=pathlib.Path(__file__).resolve().parents[2]
b=root/'planning/reviewed-baseline'
manifest=json.loads((b/'review/package-manifest.json').read_text())
def check(path,entry):
 data=path.read_bytes()
 if len(data)!=entry['bytes'] or hashlib.sha256(data).hexdigest()!=entry['sha256']:
  raise SystemExit('Hash mismatch: '+str(path.relative_to(root)))
for f in manifest['files']: check(b/f['path'],f)
counts={}
reviewed_sql=json.loads((b/'review/sql-export-manifest.json').read_text())['files']
for f in reviewed_sql:
 if f['kind'] in ('forward','down','tests'):
  check(root/f['path'],f);counts[f['kind']]=counts.get(f['kind'],0)+1
if len(manifest['files'])!=179 or counts!={'forward':21,'down':21,'tests':8}:
 raise SystemExit('Count mismatch: '+str(counts))
print('PASS: 179 reviewed entries; integrated SQL 21 forward / 21 rollback / 8 test files, byte-identical')

extensions=[
 {'kind':'forward','path':'supabase/migrations/022_session_approval_gate.sql','bytes':7753,'sha256':'f631ed91c11aecf0ab6a1f8e6dbfc85f0a13c0521e200bb7d361dd8d3d5d5088'},
 {'kind':'down','path':'supabase/rollbacks/022_session_approval_gate_down.sql','bytes':4412,'sha256':'94f1b652e26c2eeb7e49d7e83d2e933aac44da8194230f147433a1e69d14d481'},
 {'kind':'forward','path':'supabase/migrations/023_session_gate_hardening.sql','bytes':2272,'sha256':'708970f2632b8aea00f4c75a0025f1239937f48a8efd0ac9f890b484cc8be21e'},
 {'kind':'down','path':'supabase/rollbacks/023_session_gate_hardening_down.sql','bytes':1607,'sha256':'3739f58b79bc2968fc1908b089736a9428048d13697e556e60f10fe551231fe3'},
 {'kind':'forward','path':'supabase/migrations/024_session_revocation.sql','bytes':2412,'sha256':'a197b94df15cb7c54edd8d784abfc7bc38e17d5c63ebeea41e576e2daa21f102'},
 {'kind':'down','path':'supabase/rollbacks/024_session_revocation_down.sql','bytes':2309,'sha256':'a8a1aad7248a438216c909b5c61e8ca57a4e72f623d6ee139d2c2aa1a097e79a'},
 {'kind':'forward','path':'supabase/migrations/025_seed_skills_catalog.sql','bytes':11019,'sha256':'8432e79783e8fe334f32fbb9a629672549069867f3055421c168061460a715b7'},
 {'kind':'down','path':'supabase/rollbacks/025_seed_skills_catalog_down.sql','bytes':1619,'sha256':'acc30e948b2f1d1e70d382ec7681262912fb129cfb92fdd0b7427aceb0b3a52b'},
 {'kind':'forward','path':'supabase/migrations/026_seed_ai_prompts_and_synthetic_model.sql','bytes':3197,'sha256':'3a359ab23305e855f85479bb7791def3311e76b6a8032b00e32d9c8e5c8c77dc'},
 {'kind':'down','path':'supabase/rollbacks/026_seed_ai_prompts_and_synthetic_model_down.sql','bytes':2687,'sha256':'a5af9325aece7ff7c3b84dd983c53aab334b77259d38b192d26f8c66bb83dead'},
 {'kind':'forward','path':'supabase/migrations/027_seed_gemini_real_user_models.sql','bytes':1837,'sha256':'017ad34f7a2c970a0514811b257cbc72a12b81c8b4c4e5720d0e15d6bc6b4555'},
 {'kind':'down','path':'supabase/rollbacks/027_seed_gemini_real_user_models_down.sql','bytes':890,'sha256':'0752897f7d7fa9bf3478a1d52c867c5ff100ee628b51bf64acf5262e69dab6d4'},
 {'kind':'forward','path':'supabase/migrations/028_r37_wave3_performance_indexes.sql','bytes':1160,'sha256':'eade35f1d67c562e428c1a18204292e540f129c4428b541aef68a8da48a87937'},
 {'kind':'down','path':'supabase/rollbacks/028_r37_wave3_performance_indexes_down.sql','bytes':479,'sha256':'e60b3302bd594a8b062a61ee379fb88b9ad76fd06fc806465845f1778109bd7c'},
 {'kind':'forward','path':'supabase/migrations/029_r37_wave4_private_function_hardening.sql','bytes':2450,'sha256':'12138bc75ab873a0986f2b634bfbda8853ae874a67b68612ce910fae9a2bbc8a'},
 {'kind':'down','path':'supabase/rollbacks/029_r37_wave4_private_function_hardening_down.sql','bytes':1597,'sha256':'fea9ec45a3c366f56f5f21d6f6df79d1bb4c11c98e879e36bd8f6f774f2b8b9c'},
 {'kind':'tests','path':'supabase/tests/database/009_r37_wave4_security.test.sql','bytes':9783,'sha256':'a116f48d38a5b40d4006d9d01a0db66de25b2b93cd8cbc8319045468902a016c'},
 {'kind':'forward','path':'supabase/migrations/030_r39_zero_cost_remediation.sql','bytes':22593,'sha256':'7da7505f4b4692944279e2cbc282030cca30d0723d321e3ac2fac660d377602f'},
 {'kind':'down','path':'supabase/rollbacks/030_r39_zero_cost_remediation_down.sql','bytes':12636,'sha256':'ac1d230c65c9c31cf29e7a3e24269cbf55e7a634a552aa4c421c0f352a2b8695'},
 {'kind':'tests','path':'supabase/tests/database/010_r39_zero_cost_remediation.test.sql','bytes':19754,'sha256':'8e45a142ffbbb617319bd9550360063b2cff1e9f4f1e4c89c2bc249c1ea666d0'},
 {'kind':'forward','path':'supabase/migrations/031_ai_free_tier_fallback_and_pricing.sql','bytes':3773,'sha256':'5fedcabca3c62c7c713b1bf3adec849495063c5611fab78684cd713be56c0a99'},
 {'kind':'down','path':'supabase/rollbacks/031_ai_free_tier_fallback_and_pricing_down.sql','bytes':2006,'sha256':'88e157c69c55017e001e73ee8d9161d43050170d0ec539f6422e034cc1958adb'},
]
for f in extensions: check(root/f['path'],f)
def paths(folder):
 return {str(p.relative_to(root)).replace('\\','/') for p in (root/folder).glob('*.sql')}
for kind,folder in [('forward','supabase/migrations'),('down','supabase/rollbacks'),('tests','supabase/tests/database')]:
 expected={f['path'] for f in reviewed_sql if f['kind']==kind}|{f['path'] for f in extensions if f['kind']==kind}
 actual=paths(folder)
 if actual!=expected:
  raise SystemExit(f'SQL directory inventory mismatch for {kind}: unexpected={sorted(actual-expected)}, missing={sorted(expected-actual)}')
print('PASS: scoped SQL extensions 022-031 forward / rollback and additive pgTAP 009-010 registered; no unregistered SQL inventory')
