import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { DatabaseService } from '../auth/services/database.service.js';
import { missingFields } from '../common/profile-completeness.js';
import { fail } from '../common/http.js';
import type {
  AliasInput,
  ConfirmGoal,
  LearningPatch,
  PreferencesPatch,
  ProfilePatch,
  ProfileResponseDTO,
  ProgressInitializationStatus,
  RoleOptionDTO,
  SkillAliasInterpretationResponseDTO,
  UnresolvedSkillCandidateDTO,
  UnresolvedSkillDTO,
} from './profile.dto.js';

export interface TransactionalQueryExecutor {
  query: EntityManager['query'];
}

@Injectable()
export class ProfileService {
  constructor(private readonly database: DatabaseService) {}
  async read(id: string): Promise<ProfileResponseDTO> {
    return this.database.transaction(id, (db) => this.view(db, id));
  }
  private async view(
    db: TransactionalQueryExecutor,
    id: string,
    progress?: ProgressInitializationStatus,
    unresolved_skills: UnresolvedSkillDTO[] = [],
  ): Promise<ProfileResponseDTO> {
    const [p] = await db.query(
      'SELECT p.*,pr.learning_preference FROM public.user_profiles p JOIN public.user_preferences pr USING(user_id) WHERE p.user_id=$1',
      [id],
    );
    if (!p) fail(404, 'RESOURCE_NOT_FOUND', 'Profile not found');
    const skills = await db.query(
      `SELECT s.id AS skill_id,s.canonical_name AS name,
      EXISTS(SELECT 1 FROM public.user_skill_aliases a WHERE a.user_id=$2 AND a.skill_id=s.id) AS alias_resolved,
      COALESCE((SELECT sp.learning_state::text FROM public.skill_progress sp WHERE sp.user_id=$2 AND sp.skill_id=s.id ORDER BY CASE sp.learning_state WHEN 'proficient' THEN 3 WHEN 'practicing' THEN 2 WHEN 'learning' THEN 1 ELSE 0 END DESC LIMIT 1),'learning') AS learning_state,
      CASE WHEN EXISTS(SELECT 1 FROM public.skill_progress sp WHERE sp.user_id=$2 AND sp.skill_id=s.id AND sp.evidence_count>0) THEN 'evidence' ELSE 'self_reported' END AS source FROM public.skills s WHERE s.id=ANY($1::uuid[]) ORDER BY s.canonical_name`,
      [p.self_reported_skill_ids ?? [], id],
    );
    const goals = await db.query(
      "SELECT id FROM public.career_goals WHERE user_id=$1 AND status='confirmed'",
      [id],
    );
    return {
      current_role: p.current_role_title ?? null,
      education: p.education ?? null,
      education_level: p.education ?? null,
      experience_level: p.experience_level ?? null,
      existing_skills: (skills ?? []).map((skill: any) => ({
        skill_id: String(skill.skill_id),
        name: String(skill.name),
        alias_resolved: Boolean(skill.alias_resolved),
        learning_state: skill.learning_state ?? 'learning',
        source: skill.source === 'evidence' ? 'evidence' : 'self_reported',
      })),
      existing_skills_none: Boolean(p.existing_skills_none),
      learning_preference: p.learning_preference ?? null,
      preferred_daily_hours:
        p.preferred_daily_hours === null ||
        p.preferred_daily_hours === undefined
          ? null
          : Number(p.preferred_daily_hours),
      timezone: p.timezone ?? null,
      timezone_detected: Boolean(p.timezone_detected),
      active_career_goal_ids: (goals ?? []).map((g: any) => String(g.id)),
      profile_complete: missingFields(p, (goals ?? []).length > 0).length === 0,
      missing_fields: missingFields(p, (goals ?? []).length > 0),
      unresolved_skills: unresolved_skills.map((item) => ({
        input: String(item.input),
        candidates: (item.candidates ?? []).map(
          (candidate: UnresolvedSkillCandidateDTO) => ({
            skill_id: String(candidate.skill_id),
            name: String(candidate.name),
          }),
        ),
      })),
      progress_initialization:
        progress ||
        ((goals ?? []).length
          ? 'unchanged'
          : 'deferred_until_level_confirmation'),
      updated_at: p.updated_at,
    };
  }
  async initializeProgress(
    db: TransactionalQueryExecutor,
    id: string,
  ): Promise<ProgressInitializationStatus> {
    const levels = await db.query(
      "SELECT DISTINCT target_level FROM public.career_goals WHERE user_id=$1 AND status='confirmed' AND target_level IS NOT NULL",
      [id],
    );
    if (!levels || !levels.length) return 'deferred_until_level_confirmation';
    const targetLevels = levels.map((row: { target_level: string }) =>
      String(row.target_level),
    );
    const rows = await db.query(
      `INSERT INTO public.skill_progress(user_id,skill_id,career_level,learning_state,state_reason)
      SELECT p.user_id,skill_id,lvl,'learning','Self-reported skill; confirmed goal level'
      FROM public.user_profiles p
      CROSS JOIN unnest(p.self_reported_skill_ids) AS skill_id
      CROSS JOIN unnest($2::public.career_level[]) AS lvl
      WHERE p.user_id=$1 AND NOT p.existing_skills_none AND cardinality(p.self_reported_skill_ids) > 0
      ON CONFLICT(user_id,skill_id,career_level) DO UPDATE SET learning_state='learning',state_reason=CASE WHEN skill_progress.state_reason IS DISTINCT FROM 'Self-reported skill; confirmed goal level' THEN 'Self-reported skill; confirmed goal level' ELSE 'Reconfirmed self-reported skill; confirmed goal level' END
      WHERE skill_progress.learning_state='not_started' RETURNING id`,
      [id, targetLevels],
    );
    const changed = Array.isArray(rows) && rows.length > 0;
    return changed ? 'initialized' : 'unchanged';
  }
  async patch(id: string, input: ProfilePatch): Promise<ProfileResponseDTO> {
    return this.database.transaction(
      id,
      async (db) => {
        const [old] = await db.query(
          'SELECT * FROM public.user_profiles WHERE user_id=$1 FOR UPDATE',
          [id],
        );
        if (!old) fail(404, 'RESOURCE_NOT_FOUND', 'Profile not found');
        if (input.existing_skills && input.existing_skills.length > 100) {
          fail(422, 'VALIDATION_FAILED', 'At most 100 skills', [
            {
              field: 'existing_skills',
              code: 'VALIDATION_FAILED',
              message: 'At most 100 skills',
            },
          ]);
        }
        if (input.existing_skills_none && input.existing_skills?.length)
          fail(
            422,
            'VALIDATION_FAILED',
            'None cannot be combined with existing skills',
            [
              {
                field: 'existing_skills',
                code: 'VALIDATION_FAILED',
                message: 'None cannot be combined with existing skills',
              },
            ],
          );
        let skillIds: string[] = Array.isArray(old.self_reported_skill_ids)
          ? [...old.self_reported_skill_ids]
          : [];
        const unresolved: UnresolvedSkillDTO[] = [];
        if (input.existing_skills) {
          skillIds = [];
          const validatedNames: string[] = [];
          for (const rawSkill of input.existing_skills) {
            const name =
              typeof rawSkill?.name === 'string' ? rawSkill.name.trim() : '';
            if (!name || Array.from(name).length > 80) {
              fail(
                422,
                'VALIDATION_FAILED',
                'Skill name must be between 1 and 80 characters',
                [
                  {
                    field: 'existing_skills',
                    code: 'VALIDATION_FAILED',
                    message: 'Skill name must be between 1 and 80 characters',
                  },
                ],
              );
            }
            validatedNames.push(name);
          }

          if (validatedNames.length > 0) {
            const resolvedRows = await db.query(
              `SELECT DISTINCT inp.idx::int AS idx, s.id
                 FROM unnest($2::text[]) WITH ORDINALITY AS inp(name, idx)
                 JOIN public.skills s
                   ON s.status = 'approved'
                  AND s.deleted_at IS NULL
                  AND (
                    lower(s.canonical_name) = lower(inp.name)
                    OR EXISTS (
                      SELECT 1
                        FROM public.skill_aliases a
                       WHERE a.skill_id = s.id
                         AND a.status = 'validated'
                         AND a.alias_normalized = lower(inp.name)
                    )
                    OR EXISTS (
                      SELECT 1
                        FROM public.user_skill_aliases a
                       WHERE a.user_id = $1
                         AND a.skill_id = s.id
                         AND a.alias_normalized = lower(inp.name)
                    )
                  )
                ORDER BY idx ASC`,
              [id, validatedNames],
            );

            const matchedByIdx = new Map<number, string[]>();
            for (const row of Array.isArray(resolvedRows) ? resolvedRows : []) {
              const idx = Number(row.idx);
              if (!Number.isInteger(idx) || !row.id) continue;
              const list = matchedByIdx.get(idx) ?? [];
              list.push(String(row.id));
              matchedByIdx.set(idx, list);
            }

            const unresolvedEntries: Array<{
              input: string;
              pattern: string;
            }> = [];
            for (let i = 0; i < validatedNames.length; i += 1) {
              const name = validatedNames[i]!;
              const matches = matchedByIdx.get(i + 1) ?? [];
              if (matches.length === 1) {
                skillIds.push(matches[0]!);
              } else {
                unresolvedEntries.push({
                  input: name,
                  pattern: `%${name.replace(/[%_\\]/g, '\\$&')}%`,
                });
              }
            }

            if (unresolvedEntries.length > 0) {
              const patterns = unresolvedEntries.map((entry) => entry.pattern);
              const candidateRows = await db.query(
                `SELECT inp.idx::int AS idx,
                        cand.skill_id,
                        cand.name
                   FROM unnest($1::text[]) WITH ORDINALITY AS inp(pattern, idx)
                   JOIN LATERAL (
                     SELECT id AS skill_id, canonical_name AS name
                       FROM public.skills
                      WHERE status = 'approved'
                        AND deleted_at IS NULL
                        AND canonical_name ILIKE inp.pattern ESCAPE '\\'
                      ORDER BY canonical_name
                      LIMIT 5
                   ) cand ON true
                  ORDER BY idx ASC, cand.name ASC`,
                [patterns],
              );

              const candidatesByIdx = new Map<
                number,
                Array<{ skill_id: string; name: string }>
              >();
              for (const row of Array.isArray(candidateRows)
                ? candidateRows
                : []) {
                const idx = Number(row.idx);
                if (!Number.isInteger(idx) || !row.skill_id) continue;
                const list = candidatesByIdx.get(idx) ?? [];
                list.push({
                  skill_id: String(row.skill_id),
                  name: String(row.name),
                });
                candidatesByIdx.set(idx, list);
              }

              for (let i = 0; i < unresolvedEntries.length; i += 1) {
                unresolved.push({
                  input: unresolvedEntries[i]!.input,
                  candidates: candidatesByIdx.get(i + 1) ?? [],
                });
              }
            }
          }
          skillIds = [...new Set(skillIds)];
        }
        if (input.existing_skills_none) skillIds = [];
        if (skillIds.length > 100) {
          fail(422, 'VALIDATION_FAILED', 'At most 100 skills', [
            {
              field: 'existing_skills',
              code: 'VALIDATION_FAILED',
              message: 'At most 100 skills',
            },
          ]);
        }
        const nextExperienceLevel =
          input.experience_level ?? old.experience_level;
        const leftBeginner =
          old.experience_level === 'beginner' &&
          nextExperienceLevel !== 'beginner';
        const none =
          skillIds.length > 0
            ? false
            : (input.existing_skills_none ??
              (input.existing_skills !== undefined
                ? false
                : leftBeginner
                  ? false
                  : Boolean(old.existing_skills_none)));
        const educationInput = input.education ?? input.education_level;
        const education =
          educationInput !== undefined
            ? educationInput.trim() === ''
              ? null
              : educationInput.trim()
            : old.education;
        await db.query(
          `UPDATE public.user_profiles SET current_role_title=$2,education=$3,experience_level=$4,self_reported_skill_ids=$5,existing_skills_none=$6 WHERE user_id=$1`,
          [
            id,
            input.current_role ?? old.current_role_title,
            education,
            nextExperienceLevel,
            skillIds,
            none,
          ],
        );
        const progress = await this.initializeProgress(db, id);
        return this.view(db, id, progress, unresolved);
      },
      true,
      true,
    );
  }
  async preferences(
    id: string,
    input: PreferencesPatch,
  ): Promise<ProfileResponseDTO> {
    return this.database.transaction(
      id,
      async (db) => {
        await db.query(
          'UPDATE public.user_preferences SET learning_preference=$2 WHERE user_id=$1',
          [id, input.learning_preference],
        );
        return this.view(db, id);
      },
      true,
      true,
    );
  }
  async learning(
    id: string,
    input: LearningPatch,
  ): Promise<ProfileResponseDTO> {
    return this.database.transaction(
      id,
      async (db) => {
        await db.query(
          'UPDATE public.user_profiles SET timezone=COALESCE($2,timezone),preferred_daily_hours=COALESCE($3,preferred_daily_hours),timezone_detected=CASE WHEN $2::text IS NULL THEN timezone_detected ELSE false END WHERE user_id=$1',
          [id, input.timezone ?? null, input.preferred_daily_hours ?? null],
        );
        return this.view(db, id);
      },
      true,
      true,
    );
  }
  async alias(
    id: string,
    input: AliasInput,
  ): Promise<SkillAliasInterpretationResponseDTO> {
    return this.database.transaction(
      id,
      async (db) => {
        const trimmedInput =
          typeof input?.input === 'string' ? input.input.trim() : '';
        if (!trimmedInput || Array.from(trimmedInput).length > 80) {
          fail(
            422,
            'VALIDATION_FAILED',
            'Alias input must be between 1 and 80 characters',
            [
              {
                field: 'input',
                code: 'VALIDATION_FAILED',
                message: 'Alias input must be between 1 and 80 characters',
              },
            ],
          );
        }
        const [skill] = await db.query(
          "SELECT id FROM public.skills WHERE id=$1 AND status='approved' AND deleted_at IS NULL",
          [input.skill_id],
        );
        if (!skill) fail(404, 'SKILL_NOT_FOUND', 'Skill not found');
        const [p] = await db.query(
          'SELECT self_reported_skill_ids FROM public.user_profiles WHERE user_id=$1 FOR UPDATE',
          [id],
        );
        if (!p) fail(404, 'RESOURCE_NOT_FOUND', 'Profile not found');
        const ids = [
          ...new Set<string>([
            ...(Array.isArray(p.self_reported_skill_ids)
              ? p.self_reported_skill_ids
              : []),
            input.skill_id,
          ]),
        ];
        if (ids.length > 100)
          fail(422, 'VALIDATION_FAILED', 'At most 100 skills', [
            {
              field: 'existing_skills',
              code: 'VALIDATION_FAILED',
              message: 'At most 100 skills',
            },
          ]);
        await db.query(
          `INSERT INTO public.user_skill_aliases(user_id,input_alias,alias_normalized,skill_id) VALUES($1,$2,lower($2),$3) ON CONFLICT(user_id,alias_normalized) DO UPDATE SET skill_id=excluded.skill_id,input_alias=excluded.input_alias`,
          [id, trimmedInput, input.skill_id],
        );
        await db.query(
          'UPDATE public.user_profiles SET self_reported_skill_ids=$2,existing_skills_none=false WHERE user_id=$1',
          [id, ids],
        );
        return {
          input: trimmedInput,
          skill_id: input.skill_id,
          scope: 'user',
          added_to_profile: true,
          progress_initialization: await this.initializeProgress(db, id),
        };
      },
      true,
      true,
    );
  }
  async goal(db: TransactionalQueryExecutor, id: string, goalId: string) {
    const [g] = await db.query(
      `SELECT g.*,r.name AS role_name,(SELECT id FROM public.roadmaps WHERE career_goal_id=g.id LIMIT 1) AS roadmap_id FROM public.career_goals g LEFT JOIN public.career_roles r ON r.id=g.proposed_role_id WHERE g.user_id=$1 AND g.id=$2`,
      [id, goalId],
    );
    if (!g) fail(404, 'RESOURCE_NOT_FOUND', 'Career goal not found');
    const alternatives = await db.query(
      'SELECT id AS canonical_role_id,name FROM public.career_roles WHERE id=ANY($1::uuid[])',
      [g.alternative_role_ids ?? []],
    );
    const alternativeRoles: RoleOptionDTO[] = (
      Array.isArray(alternatives) ? alternatives : []
    ).map((role: { canonical_role_id: string; name: string }) => ({
      canonical_role_id: String(role.canonical_role_id),
      name: String(role.name),
      // The role catalog has no authoritative goal-specific rationale.
      rationale: null,
    }));
    return {
      id: g.id,
      goal_text: g.goal_text,
      status: g.status,
      clarification_round: g.clarification_round,
      clarification_question: g.clarification_question ?? null,
      proposed_role: g.proposed_role_id
        ? { canonical_role_id: g.proposed_role_id, name: g.role_name }
        : null,
      alternative_roles: alternativeRoles,
      suggested_level: g.suggested_level ?? null,
      target_level: g.target_level ?? null,
      roadmap_id: g.roadmap_id ?? null,
      created_at: g.created_at,
    };
  }
  async readGoal(id: string, goalId: string) {
    return this.database.transaction(id, (db) => this.goal(db, id, goalId));
  }
  async confirm(id: string, goalId: string, input: ConfirmGoal) {
    return this.database.transaction(
      id,
      async (db) => {
        // C05 EP-C05/C09 Screen11: the guard's earlier transaction is not the write boundary.
        const [access] = await db.query(
          "SELECT private.effective_feature_access($1,'roadmap_generator') AS enabled",
          [id],
        );
        if (!access?.enabled)
          fail(
            403,
            'FEATURE_DISABLED',
            'Roadmap generation access is disabled',
          );
        const [g] = await db.query(
          'SELECT * FROM public.career_goals WHERE id=$2 AND user_id=$1 FOR UPDATE',
          [id, goalId],
        );
        if (!g) fail(404, 'RESOURCE_NOT_FOUND', 'Career goal not found');
        if (g.status === 'confirmed')
          fail(
            409,
            'GOAL_ALREADY_CONFIRMED',
            'Career goal is already confirmed',
          );
        if (g.status !== 'awaiting_confirmation')
          fail(409, 'INVALID_STATE_TRANSITION', 'Goal must await confirmation');
        if (
          g.proposed_role_id !== input.canonical_role_id &&
          !(
            Array.isArray(g.alternative_role_ids) &&
            g.alternative_role_ids.includes(input.canonical_role_id)
          )
        )
          fail(422, 'ROLE_MISMATCH', 'Choose a proposed role');
        const [count] = await db.query(
          "SELECT count(*)::int AS count FROM public.career_goals WHERE user_id=$1 AND status='confirmed'",
          [id],
        );
        if (count.count >= 3)
          fail(409, 'ROADMAP_LIMIT_REACHED', 'At most 3 active career goals');
        await db.query(
          "UPDATE public.career_goals SET confirmed_role_id=$2,target_level=$3,status='confirmed',confirmed_at=clock_timestamp() WHERE id=$1 AND user_id=$4",
          [goalId, input.canonical_role_id, input.target_level, id],
        );
        await this.initializeProgress(db, id);
        return this.goal(db, id, goalId);
      },
      true,
      true,
    );
  }
}
