# Active source register

Status vocabulary: Planned = absent future deliverable; Draft = authored, review pending; Approved/Adopted = adopted for implementation by this owner task; Historical = retained evidence, no current authority. Adoption never means runtime/release acceptance. The C01–C09 adoption below belongs to the reviewed repository-alignment decision; DOC-01 preserves its bytes and does not re-certify runtime readiness.

| ID/version | Path | Status | Authority | Provenance |
|---|---|---|---|---|
| C01 1.4.1 | [PRD.md](../../docs/01-product/PRD.md) | Approved/Adopted | Product scope/invariants | Exact upload; source-manifest.json; baseline-equal |
| C02 1.1.1 | [SAD.md](../../docs/02-architecture/SAD.md) | Approved/Adopted | Architecture and embedded ADRs 001–020 | Exact upload; source-manifest.json; baseline-equal |
| C03 1.2.2 | [DDD.md](../../docs/03-domain/DDD.md) | Approved/Adopted | Domain meaning; C06 owns exact DDL | Exact upload; source-manifest.json; baseline-equal |
| C04 1.1.1 | [DIS.md](../../docs/04-database/DIS.md) | Approved/Adopted | Database implementation procedures | Exact upload; source-manifest.json; baseline-equal |
| C05 1.5.1 | [API-Specification.md](../../docs/05-api/API-Specification.md) | Approved/Adopted | HTTP/DTO/error contracts | Exact upload; source-manifest.json; baseline-equal |
| C06 1.2.2 | [DMS.md](../../docs/04-database/DMS.md) | Approved/Adopted | Exact physical SQL and adopted history | Exact upload; source-manifest.json; baseline-equal |
| C07 1.1 | [validation-report.md](../../docs/04-database/validation-report.md) | Approved/Adopted | Validation expectations and scoped historical claims | Exact upload; source-manifest.json; baseline-equal |
| C08 1.1.1 | [AI-System-Design.md](../../docs/02-architecture/AI-System-Design.md) | Approved/Adopted | AI behavior and orchestration | Exact upload; source-manifest.json; baseline-equal |
| C09 2.0.2 | [UIUX-Specification.md](../../docs/01-product/UIUX-Specification.md) | Approved/Adopted | Screens/interactions and frontend states | Exact upload; source-manifest.json; baseline-equal |

## Authority and conflict resolution

Use subject-specific authority, rather than treating diagrams as permission to expand scope. C01 invariants override downstream behavior. C06 controls physical objects when DDD/DIS shorthand differs. C05 owns endpoint keys and DTOs. Accepted correction appendices refine older examples.

Keep five kinds of information separate:

| Kind | Meaning / conflict handling |
|---|---|
| Normative specification | The adopted C01–C09 requirements and accepted correction appendices; implementation is assessed against them. |
| Approved scoped exception | An explicit owner/decision record with provenance and affected requirement. It changes only its named scope; an agent cannot infer approval from existing code. |
| Derived map or plan | Context/coverage/schema indexes and execution plans link to authorities; they do not create fields, policies, enums or routes. |
| Observed implementation | A named source revision and actual code/configuration behavior; a mismatch is a finding, not an automatic amendment to a contract. |
| Execution / acceptance | A command, environment, exit/result and source/worktree identity establish limited execution. Only a named review/owner gate establishes acceptance. |

Approved decisions already recorded in [foundation decisions](../07-planning/current-phase/foundation/DECISIONS.md): D001 uses Supabase Auth plus primary PostgreSQL without legacy TypeORM replay; npm lockfiles/Vitest are retained instead of older pnpm/Jest examples. Their older branch, migration-file-location and CI-status prose is historical, not current operating guidance. Applied SQL is now frozen; the original pre-application correction wording does not authorize an in-place rewrite.

The [version note](../06-decisions/ADR/0001-technology-version-selection.md) preserves the earlier selection and identifies the later observed Next.js manifest change. An observed version is not a general upgrade authorization.

For a conflict: identify both source sections and actual source/evidence identity; record impact, existing approved resolution or missing decision in [open issues](open-issues.md) and the current task record. Use an existing scoped resolution where applicable. Otherwise block only work that depends on the unresolved policy and seek an owner decision; continue independent authorized work. Do not silently change a frozen source or promote code above intended behavior.

| Supporting source | Status / scope |
|---|---|
| `docs/00-governance/*` | Maintained task governance, not duplicate product requirements; current owner scope controls execution |
| `docs/06-decisions/ADR/0001-technology-version-selection.md` | Historical toolchain decision; retained compatibility rationale, old verification claims belong to their run |
| `docs/07-planning/current-phase/foundation/` | Historical implementation/evidence/status; bytes retained, former paths aliased |
| `planning/reviewed-baseline/` | Historical immutable package, 179 original manifest entries |
| `supabase/migrations`, `supabase/rollbacks`, `supabase/tests/database` | Adopted executable history; same historical SQL hashes |
| `docs/07-planning/current-phase/alignment/` | Historical alignment delivery and execution records; their Draft/acceptance statements belong to that delivery |
| `docs/99-archive/` | Historical only; no active authority |
| [DOC-01 record](../07-planning/current-phase/documentation-alignment/DOC-01.md) / [DOC-02 record](../07-planning/current-phase/documentation-alignment/DOC-02.md) / [DOC-03 record](../07-planning/current-phase/documentation-alignment/DOC-03.md#post-merge-reconciliation--2026-10-26) | Historical documentation deliveries, source identities, inventories and checks; DOC-03 preserves its original audit with a later post-merge addendum and is not the current-status authority |
| [M01-01 record](../07-planning/current-phase/M01-01.md) | Historical merged email/session documentation delivery; derived Draft status does not change without explicit adoption |
| [M01-02 record](../07-planning/current-phase/M01-02.md#post-merge-status-and-evidence-2026-10-25) | Historical merged bounded Redis Auth abuse-control helper/tests; scoped review/owner acceptance and separate PR/main CI evidence |
| [M01-03 record](../07-planning/current-phase/M01-03.md#post-merge-status-and-evidence-2026-10-26) | Latest merged A01/A04 email registration/resend code and synthetic tests; production provider 503 gate, provider/A02/live evidence and release acceptance remain open |
| [Shared agent workflow](agent-workflow.md) | One task execution/handoff procedure for both agents; [START-HERE](START-HERE.md) selects the latest delivery record and current authorized scope |

The nine standalone derived paths below were absent at DOC-01 and have now been authored and synchronized incrementally through `M14-D` (`Draft / review pending`). Authoring or merging derived documents never supersedes adopted C01–C09 sections, never creates duplicate policy authorities, and does not itself grant runtime or release acceptance (`R32` sub-gates and separate owner acceptance remain explicit).

| Deliverable path | Status | Intended scope / prerequisites / milestone |
|---|---|---|
| [frontend-architecture.md](../02-architecture/frontend-architecture.md) | Draft / review pending | Authored in `M14-D`: Next.js 16 App Router 25-screen map, 29/29 `C09 §2` SPEC components, SSR auth/refresh bridge, PWA boundary (no offline SW/push), WCAG 2.1 AA, and `C09 §7` privacy telemetry |
| [backend-architecture.md](../02-architecture/backend-architecture.md) | Draft / review pending | Synchronized through `M14-D`: Auth/access/transactions, durable jobs, internal AI Gateway, domain modules (`M01`–`M13`), and canonical `EP-H01` `/health` probes |
| [business-rules.md](../03-domain/business-rules.md) | Draft / review pending | Synchronized through `M14-D`: cross-milestone rule → authority → implementation/test traceability index (`M01`–`M14`) |
| [DB-schema-map.md](../04-database/DB-schema-map.md) | Draft / review pending | Synchronized through `R39`: frozen `000`–`029` + forward `030` migration inventory (`021` intentionally unused; `50` public tables + `private.approved_auth_sessions`), standalone `admin_bootstrap.sql` & `ai_budget_ceiling.example.sql`, AI ops triggers/RLS, and `E01` 5-FK exception register |
| [openapi.yaml](../05-api/openapi.yaml) | Draft / review pending | Synchronized through `M14-A`: complete `85`-route contract (`81` canonical C05 HTTP routes including `EP-H01` `/health` + `4` documented compatibility aliases), 1-to-1 parity verified |
| [DTO-DB-mapping.md](../05-api/DTO-DB-mapping.md) | Draft / review pending | Synchronized through `M14-D`: full `M01`–`M14` DTO ↔ SQL ownership, locking, retention, `EP-H01`, and `C09 §7` telemetry boundaries |
| [QA-plan.md](../08-testing/QA-plan.md) | Draft / review pending | Synchronized through `M14-D`: complete `M01`–`M14` verification matrix and `R32` 7-sub-gate release ledger distinguishing `SPECIFIED`/`IMPLEMENTED`/`EXECUTED`/`ACCEPTED` |
| [AI-evaluation.md](../08-testing/AI-evaluation.md) | Draft / review pending | Synchronized through `M14-D`: 9-task AI evaluation matrix, adversarial safety/parity/grounding guardrails, and pending staging 8-role × 3-language multi-provider sweep |
| [deployment.md](../09-operations/deployment.md) | Draft / review pending | Authored in `M14-D`: environment topology, named-owner matrix, rollout/rollback, `EP-H01` gating, `R14`/`R31` Redis policies, `C06 §20` autovacuum, `R22` capacity, `R23` PITR drill, and `E01` register (no deployment authorized) |
| [admin_bootstrap.sql](../../supabase/seeds/admin_bootstrap.sql) | Draft / review pending | Delivered in `M13-01`: standalone non-migration idempotent `platform_admin` bootstrap & rotation SQL; adopted `018`/`020`/`025`–`027` seeds stay immutable |
