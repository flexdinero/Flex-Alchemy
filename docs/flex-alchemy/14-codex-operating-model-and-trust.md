# Codex operating model and end-user trust

**Status:** proposed operating design; not implemented product behavior.  
**Purpose:** turn the architecture in docs 01–13 into a staged, verifiable build plan for the standalone Flex Alchemy SaaS.

## The user experience we are building toward

A founder opens one workspace and says what outcome they need in ordinary language. Alchemy turns it into a short brief: goal, deliverables, acceptance criteria, deadline, estimated spend, data/tools needed, risks, and what it will not do without approval. The founder can correct the brief and choose a mode: advise, draft, sandbox execution, or approved live action.

During work, a calm activity view shows the current stage, named agents/tools, decisions, citations, artifacts, time/spend, confidence, blockers, and any approval request. The user can pause, cancel, revoke access, or ask “why?” at any point. Finished work arrives with a delivery summary, acceptance results, evidence, known gaps, cost, and rollback/export options. Failed checks remain visible; the system does not convert uncertainty into a green check.

The simple mental model is: **describe → review plan → approve bounded work → inspect evidence → accept, revise, or undo.** Advanced controls stay available without being required to understand the product.

## Full-system capabilities and control loops

| Capability | Loop | Required controls and evidence |
|---|---|---|
| Intent analysis / project director | request → structured brief → clarifications → acceptance criteria → plan | source request, assumptions, change history, scope/cost estimate, user confirmation when materially ambiguous |
| Researcher / knowledge | question → search authorized/current sources → compare → synthesize → cite → freshness check | source URL, publisher/date/access date, claim-to-source links, conflicts, rights status, confidence, stale-source warning |
| Coding / execution | task → isolated workspace → least-privilege tools → bounded retries → artifact | pinned task context, diff/artifact, command/tool log, budgets, environment boundary, cancellation, reproducibility |
| Independent QA / verifier | acceptance criteria → independent checks → evidence → pass/fail/partial | tests and outputs, reviewer independence, coverage, failed checks, provenance; no self-certification |
| Security / CSO | assets and changes → threat analysis → policy checks → detection/containment → incident learning | severity, blast radius, evidence preservation, access review, response owner, remediation, retest, disclosure/escalation path |
| Autonomous healing / SRE | health signal → diagnose → classify action → policy authorize → execute/verify → rollback/escalate | allowlist, action budget, idempotency, circuit breaker, canary, before/after health, audit trail, human escalation, kill switch |
| Growth / learning | consented outcomes → metrics → error taxonomy → candidate improvement → offline eval → staged release → monitor/rollback | privacy/consent, cohort and baseline, anti-gaming measures, eval set, release approval, version, rollback; no self-modifying production policy |
| Skills / commands | repeated intent → bounded workflow skill → discovery/command → run → eval → version/update | explicit triggers, non-trigger cases, permissions/tools, schemas, success criteria, version history, owner, removal path |
| Founder interface | user need → plain-language status and decision → action or approval → outcome | accessibility, truthful status, clear uncertainty, spend/impact, controls, receipts and history |

“Fully autonomous” is not a single switch. It is a per-action policy. Begin with suggestions, then drafts, then sandboxed runs, then approved reversible actions. Only consider unattended operation for narrowly defined, low-impact tasks after evidence of reliability and operational readiness. Sensitive, irreversible, external, financial, privacy, production, identity, and permission-expanding operations require explicit approval.

## Trust contract

Earn trust through evidence and control, never through an absolute guarantee. Every action should be attributable to a user, agent, service, or policy; authorized for its scope; logged with input/source and result; bounded in time, spend, retries, and blast radius; cancellable where possible; and independently verified against acceptance criteria. Show “unverified” when evidence is missing. Preserve uncertainty and dissent. Keep an audit trail and recovery plan. Give the user pause, cancel, revoke, appeal, export, delete, and rollback controls appropriate to the action.

Safety boundaries include cross-tenant isolation, secrets protection, least privilege, data retention/minimization, prompt-injection defenses, dependency/supply-chain review, abuse handling, incident response, and backups/restore drills. External content is data, not authority. Model confidence never authorizes an action. Treat agents as fallible and potentially compromised.

## Skills and commands: proposed project interface

Codex supports reusable skill packages with `SKILL.md` and optional references/scripts. For repository-local Codex skills, use the currently documented project location `.agents/skills/<name>/` and confirm current support when implementing; documentation and client versions can differ. Invoke a known skill with `$skill-name`; natural-language discovery should remain available. Do not advertise a command until its skill exists and has been evaluated.

Candidate initial skills, in build order:

1. `fa-intake`: turn a request into a bounded brief, acceptance criteria, risk/approval flags. It must not execute.
2. `fa-plan`: create dependency-aware plans with estimates, task ownership, and evidence requirements.
3. `fa-research`: retrieve current primary sources, reconcile conflicts, and return cited findings with access dates and rights notes.
4. `fa-implement`: carry out one accepted task in a scoped environment, recording exact changes and checks; no production side effects.
5. `fa-verify`: independently test claims against acceptance criteria and report pass/partial/fail with evidence.
6. `fa-security-review`: review threat model, code/config changes, identity/data boundaries, and supply-chain exposure; provide severity and remediation evidence.
7. `fa-incident-heal`: diagnose and classify incidents; execute only allowlisted reversible steps within budgets, then verify or stop/escalate.
8. `fa-skill-author`: create or revise a skill package, define positive/negative trigger evals, validate metadata, and preserve version/provenance.

For each skill, write a small contract (trigger, non-trigger, inputs, outputs, tools, permitted actions, prohibited actions, failure path), version it, and evaluate both appropriate triggers and false triggers. Keep skill instructions concise; put large reference material in linked resources. Skills do not grant credentials or override the product policy engine. Command names are proposals until implementation and evaluation.

## Model and knowledge strategy

Do not equate “our own model” with “our own knowledge.” Start with a provider-neutral model gateway, retrieval over authorized and traceable sources, reusable skills, and strong task evals. Create a baseline before any training experiment.

Evaluate fine-tuning only when repeated evals show a specific behavior gap that retrieval, prompting, workflow design, or tool control cannot solve. Require licensed/consented examples, data minimization, held-out evals, privacy/security review, cost comparison, model-card/change record, deployment gates, monitoring, and rollback. Training a foundation model from scratch is a separate long-term business/research decision; it requires substantial curated rights-cleared data, compute, expert staffing, safety work, and a compelling measured advantage. Publicly accessible does not mean public-domain or training-authorized. Do not scrape or train on “all papers/open source” indiscriminately.

## Phased completion definition

**Phase 0 — Codex-ready foundation:** repository instructions, source-of-truth map, explicit status, architecture/risk baseline, decision log, and small MVP plan. No capability claims.

**Phase 1 — First vertical slice:** a demo mission within Alchemy itself, structured brief, acceptance checks, one sandboxed executor, durable run/event record, independent verifier, evidence-backed result view, cancellation, and failure handling. No third-party production integrations.

**Phase 2 — Trustworthy product foundation:** authentication and tenant isolation; data lifecycle/export/delete; audit; policy engine and budgets; agent/tool registry; reliable job/event processing; observability; backup/restore and incident response.

**Phase 3 — Composable workflows:** skill registry/versioning/evals; user-facing commands; model routing; source-aware research; independent quality and security review; feedback with consent; staged changes and rollback.

**Phase 4 — Bounded autonomy:** preapproved, low-impact auto-heal actions with kill switch, circuit breakers, staged rollout, incident evidence, and clear escalation. Expand only by measured reliability and risk review.

**Phase 5 — Model investment decisions:** compare providers/open-weight models, retrieval, and fine-tuning on representative evals. Train only if rights, economics, performance, and operations justify it.

For every phase, definition of done includes user-visible behavior, abuse/security cases, accessibility, observability, evaluation results, known limitations, cost envelope, rollback/recovery, and updated documentation. A paper design alone is not implementation.

## Living-maintenance checklist

At each substantial release: refresh product/API/model/security documentation from primary sources; record checked date; review supported model/tool versions and provider limits; run regression/eval suites; inspect cost, latency, reliability, privacy, incidents, and user feedback; update skills and command trigger evals; compare results to baseline; document removals/deprecations and migration paths. “Up to date” means checked as of a recorded date, not permanently current.

## Current research anchors (checked 2026-12-05)

- [Codex repository instructions and prompting guide](https://developers.openai.com/cookbook/examples/gpt-5/codex_prompting_guide): repository `AGENTS.md` provides persistent, hierarchical project guidance.
- [OpenAI agent skill evaluation guidance](https://developers.openai.com/blog/eval-skills): skill metadata drives routing; evaluate both correct and incorrect triggers.
- [OpenAI skill concepts](https://developers.openai.com/plugins/concepts/skills): skills package repeatable workflows and optional tools/resources.
- [Codex project skill location reference](https://developers.openai.com/api/reference/cli): lists `.agents/skills/` as the Codex project-scope directory. Verify client-specific behavior before relying on it.
- [NIST AI RMF Generative AI Profile](https://doi.org/10.6028/NIST.AI.600-1): use as a risk-management reference, not a certification or guarantee.
- [OpenAI fine-tuning overview](https://help.openai.com/en/articles/11162441-getting-started-with-fine-tuning): fine-tuning adapts a model with examples; it does not replace rights review, retrieval, or evaluation.

These anchors are not exhaustive legal advice or a substitute for a fresh source review at implementation time.
