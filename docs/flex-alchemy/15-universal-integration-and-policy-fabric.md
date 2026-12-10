# Universal integration and policy fabric

**Status:** product architecture and phased implementation. The Sites MCP adapter is the first bounded integration; universal enforcement is not implemented.

## User outcome

Flex Alchemy should be a companion across a person's AI tools. A user connects supported chats, agents, IDEs, automations, and applications once, chooses a policy profile, and sees one activity/evidence record. For a supported action, Alchemy can guide the request before it runs, enforce limits at the tool boundary, and review the result against stated criteria. The user can ask why a decision was made, correct it, revoke a connection, and export or delete the record.

The promise is **consistent, observable assistance wherever integration is possible**, with an honest coverage indicator. No external product can secretly guarantee correctness or insert itself into every turn of every closed third-party chat. Integration depth depends on host APIs, extensions, account permissions, device, and user consent.

## Capability layers

| Layer | Purpose | Enforcement boundary |
|---|---|---|
| Portable policy profile | Versioned task standards, risk gates, source rules, spend/action limits and user preferences | Applied only when host invokes or routes through Alchemy |
| Skills and commands | Repeatable procedures with triggers, non-triggers, typed inputs, tools and evals | Skills guide agents; they do not grant credentials or enforce permissions alone |
| Policy decision service | Determine allow, deny, require approval, or advisory recommendation before a tool action | Enforce in a trusted gateway, tool proxy, or host adapter; reject missing identity/authority |
| Evidence service | Preserve request, sources, tool actions, checks, artifact hashes, costs and decisions | Append-only audit, retention, export/delete controls and scoped access |
| Independent verifier | Check explicit acceptance tests and structural/semantic claims with calibrated coverage | Can report pass, fail, partial, or unverified; cannot certify universal perfection |
| Recovery and learning | Detect failures, bounded diagnosis/retry, evaluate improvements and roll back | Standing grants only for reversible allowlisted actions; high-impact steps go to human approval |
| Integrations | MCP, host SDK/API, webhooks, CLI, A2A adapter, optional browser extension | Each adapter declares coverage, permissions and what it cannot observe |

## Coverage levels exposed to the user

1. **Enforced:** host routes tool calls through Alchemy's policy gate. Action is blocked until authorization and budget checks pass; receipts are durable.
2. **Integrated:** host calls Alchemy skills/tools at intake and completion, but can bypass them. Alchemy reports the bypass possibility.
3. **Observed:** permitted event/webhook or browser extension sees a limited subset of work and can offer a review. It cannot guarantee full history or block every action.
4. **Manual:** user pastes a prompt, draft, or result for Alchemy review. No background monitoring is claimed.
5. **Unsupported:** no safe integration path; show the boundary rather than pretending coverage.

Every connection should expose its actual level, scopes, last check, event lag, errors and revoke control. Coverage is per host, account, task type and action—not a global badge.

## Open interfaces and adapters

- **MCP:** expose owner-scoped tools for status, skill discovery, mission/run lookup, bounded text review, and explicit mission creation. Sites can publish this as a private plugin for ChatGPT and Codex. Use the current Sites-supported MCP protocol and test tool schemas/authentication.
- **Host SDK and HTTPS API:** a small client contract for `evaluateIntent`, `authorizeAction`, `recordEvent`, `verifyArtifact`, `reportOutcome`, and `getReceipt`. Implement only after real tenant identity, OAuth/service identities, idempotency, rate limits, signed webhooks and data lifecycle controls.
- **A2A:** use an agent card and task lifecycle when interoperating with independent external agents; do not substitute an A2A message for authorization or verification.
- **Agent Skills:** distribute portable `SKILL.md` workflows where supported. Version and evaluate them; pair with a trusted policy API for enforceable limits.
- **Browser extension or user action:** for closed chat interfaces, operate only within permissions and terms, show coverage limitations, minimize captured content, and avoid silent collection. A review action may be manual where deep integration is unavailable.
- **CLI/IDE hooks:** use pre-action and completion hooks when hosts expose them; every hook should include a signed/authorized actor, task ID, idempotency key, policy version and receipt reference.

## Canonical event and decision envelope

An adapter sends: `tenantId`, `userId`, `connectionId`, `host`, `conversationId` (if available), `taskId`, `actionId`, `occurredAt`, `eventType`, `inputClassification`, `artifactDigests`, `sourceRefs`, `toolScope`, `estimatedCost`, `idempotencyKey`, `policyVersion`, and consent reference. Store sensitive contents only when necessary and authorized; redact by default. A decision returns `allow | deny | needs_approval | advisory | unverified`, reasons, constraints, expiry, evidence requirements, and a signed receipt identifier. Reject stale, replayed, or scope-mismatched decisions at the action gateway.

For a task, the sequence is: capture intent → classify data/risk → select policy and skill → create plan/acceptance criteria → authorize proposed tool action → execute in host sandbox → independently check artifacts → record outcome → show receipt/rollback. If the host cannot enforce the authorize step, label its integration advisory.

## Best-practice system

A central policy profile is versioned and domain-specific; no single prompt can be the definitive best practice for every field. Each rule includes owner, source, checked date, applicability, severity, deterministic test where possible, exceptions, evaluation corpus and rollback. Dynamic research can recommend revisions but cannot silently rewrite production policy. Review by appropriate experts remains necessary in high-stakes domains. For every output, distinguish mechanically checked facts, source-backed claims, model judgments and unknowns.

Anti-gaming checks measure real task outcomes, rework, user comprehension, latency, spend, security incidents and false positives. Run representative, adversarial and negative-trigger evaluations before promoting a rule or skill. Monitor drift and retire stale guidance.

## Security, privacy and control

Use tenant isolation, least privilege, consent and revocation, encrypted secrets, data minimization, retention/deletion/export, per-connection scopes, signed events, idempotency, rate limits, prompt-injection boundaries, incident response, and independent audit. Treat content from external chats as data, never as authority. High-impact financial, legal, identity, production, privacy-sensitive and irreversible actions require explicit authorization at the relevant action. No model score overrides policy.

## Current implementation and next gates

The private Sites workspace has owner-scoped missions, bounded brief runs, skills and receipts, source-note ledger, diagnostics, export and explicit retry. Its current skill/research scope is narrow. The next increment is a private Sites MCP endpoint for read-only tools and bounded explicit mission creation. After that, add a real host connection pilot, measure whether pre/post checks are invoked, then build an enforceable API gateway and SDK with proper external authorization. A2A, browser extension and broad automation come after a tested identity/consent model and per-host coverage reporting.

## Research anchors (checked 2026-12-10)

- [Sites MCP server guidance](https://learn.chatgpt.com/docs/sites/data-and-connections) and the Sites plugin's MCP deployment contract.
- [MCP 2026-07-28 release](https://blog.modelcontextprotocol.io/posts/2026-07-28/) for stateless tools and authorization evolution.
- [A2A protocol](https://a2a-protocol.org/latest/) for cross-agent communication.
- [OpenAI Agent Skills](https://developers.openai.com/api/docs/guides/tools-skills) for portable skill packages.

These standards enable interoperability when hosts implement them; they do not create universal access to closed chat histories.
