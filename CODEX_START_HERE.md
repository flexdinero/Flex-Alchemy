# Flex Alchemy — Codex project start

Use this file as the opening brief after connecting the `flexdinero/Flex-Alchemy` repository to Codex. The project is currently a blueprint repository. First inspect the live repository; do not assume the prior audit remains current.

## Mission

Build Flex Alchemy as a standalone, trustworthy SaaS that lets a non-specialist turn a goal into a clear plan, safely delegate bounded work to AI agents and tools, inspect evidence, and decide what gets released. Make human-to-AI and AI-to-AI collaboration understandable, useful every day, and governable. Make progress measurable without promising perfection or unconditional trust.

Treat these as first-class product capabilities, not disconnected feature names:

1. **Intent to outcome:** guided goal capture, clarification only when it changes the outcome, generated scope/acceptance criteria, progress and cost expectations, user-visible assumptions.
2. **Durable project memory:** decisions, sources, tasks, artifacts, permissions, provenance, and event history with ownership, retention, export, and deletion controls.
3. **Agent and tool orchestration:** capability registry, scoped identities, task decomposition, queueing, model/tool routing, budgets, timeouts, retries, idempotency, isolation, cancellation, and human handoffs.
4. **Skills and commands:** reusable, versioned workflow packages with clear triggers, prerequisites, tools, input/output contracts, permissions, failure paths, examples, and evals. Users should start from plain-language intents and have discoverable named commands for common work. Skills teach workflows; tools perform bounded actions. A skill must not silently grant a capability.
5. **Independent verification:** acceptance checks, adversarial review when warranted, evidence links, confidence and coverage, reproducible checks, and a clear “not verified” state. The agent that performed work must not be the sole judge of its own completion.
6. **Autonomous operations:** monitoring, diagnosis, safe healing, incident escalation, audit, rollback, and recovery drills. Auto-heal only preapproved reversible actions with explicit blast-radius and retry limits.
7. **Security and privacy:** tenant isolation, identity/authorization, threat modeling, secret management, data minimization, supply-chain controls, prompt-injection resistance, abuse detection, incident response, and safe defaults.
8. **Current research and knowledge:** sourced retrieval with freshness/provenance, versioned knowledge, conflict tracking, rights review, and evaluation. Separate retrieval/skills from fine-tuning or training.
9. **Learning and growth loops:** gather consented outcome feedback, measure task success, rework, latency, spend, incidents, and user comprehension; update prompts/skills/models only through reviewed, versioned, evaluated changes with rollback.
10. **Accessible founder experience:** one home for what is happening, what needs a decision, what was done, what evidence supports it, what it cost, and how to undo or export. Use plain language, useful defaults, progressive disclosure, accessible UX, and no requirement that the founder understand internal infrastructure.

## Build and decision principles

- Read `AGENTS.md`, the README, docs 11–13, the current master prompt, and the relevant delivery/evaluation docs. Resolve conflicts by honoring the latest explicit founder ruling and documenting any unresolved conflict.
- Verify current product/library/security guidance from primary sources before choosing stack, model APIs, skill paths, deployment, or policy. Record dated citations and distinguish fact from inference.
- Do not build a generic autonomous platform all at once. Recommend and implement an end-to-end MVP vertical slice with the smallest coherent user workflow, then expand from measured evidence.
- Before implementation, publish a short baseline: actual repository status; user journey; architecture and data boundaries; threat model; MVP acceptance criteria; staged roadmap; costs/limits; open decisions; verification and rollback plan.
- Propose an accessible, stable stack based on current evidence, project constraints, and founder priorities. Do not import components or assumptions from the founder's separate projects.
- Choose a low-risk demo workflow that belongs to Flex Alchemy itself. Do not integrate with another product's production assets or accounts without separate explicit approval.
- Build autonomy in levels: recommend -> draft -> execute in sandbox -> execute approved reversible actions -> narrowly scoped unattended operation with monitoring and kill switch. Each action is policy-checked and auditable.
- Prioritize trustworthy orchestration and evaluation before training a proprietary model. Start with licensed/authorized knowledge retrieval, prompt/context design, and task-specific skills. Consider fine-tuning only after a documented eval gap, rights-reviewed data, baseline comparison, cost case, privacy plan, and rollback path. Train a foundation model only if evidence justifies the substantial data, compute, staffing, and safety burden.
- Create project skills only for repeatable workflows after inspecting current Codex skill conventions. Initial candidates: `fa-intake`, `fa-plan`, `fa-implement`, `fa-verify`, `fa-security-review`, `fa-research`, `fa-incident-heal`, and `fa-skill-author`. Keep each skill narrow, add an explicit `should not trigger` case to its evals, and expose only commands that actually exist.
- Do not claim “complete,” “perfect,” “fully autonomous,” “fully up to date,” or “fully secure” as an absolute. Replace those with testable scope, current evidence, known limitations, and operational controls.
- No deployment, real-user data ingestion, paid model spend, model training, production integration, irreversible action, or permission expansion without explicit approval at the relevant stage.

## First Codex task

Perform a read-only inventory and source review first. Then report (in plain English):

- what exists and what is genuinely implemented;
- the current source-of-truth and conflicts;
- a recommended MVP user journey and acceptance tests;
- a minimal architecture and threat model;
- a skill/command design and staged skill evaluation plan;
- what is missing for autonomous analysis, debugging, security operations, research, coding, healing, and learning loops;
- a decision memo on retrieval vs fine-tuning vs training from scratch;
- the 30/60/90-day sequence, blockers, cost drivers, and approvals needed.

Do not start code until the baseline is coherent and a bounded first vertical slice can be verified. Then work in small, reviewable changes and report evidence, not assurances.
