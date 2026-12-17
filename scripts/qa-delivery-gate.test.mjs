import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { approvedReview, verifyDelivery } from './qa-delivery-gate.mjs';

const sha = 'a'.repeat(40);
const head = 'b'.repeat(40);
const pull = {
  number: 7,
  merged_at: '2026-01-01T12:00:00Z',
  merge_commit_sha: sha,
  base: { ref: 'main' },
  head: { sha: head },
  user: { login: 'author' },
};
const contexts = [
  'Validate OpenSpec Specifications',
  'Code Quality and Build Gates',
  'PostgreSQL ephemeral integration (25 SQL cases)',
  'Secret Scan, Dependency Audit, and OpenAPI/Cache Contracts',
  'Consolidated Playwright E2E (PostgreSQL 18 + Workerd/SessionFetch)',
];
const approval = {
  state: 'APPROVED',
  user: { login: 'reviewer' },
  submitted_at: '2026-01-01T11:00:00Z',
  commit_id: head,
};

function fixture(overrides = {}) {
  return async (path) => {
    if (path.includes('/rules/branches/'))
      return (
        overrides.rules ?? [
          { type: 'pull_request', parameters: { required_approving_review_count: 1 } },
          {
            type: 'required_status_checks',
            parameters: { required_status_checks: contexts.map((context) => ({ context })) },
          },
        ]
      );
    if (path.endsWith('/branches/main')) return { commit: { sha: overrides.branch ?? sha } };
    if (path.endsWith('/environments/qa'))
      return (
        overrides.environment ?? {
          protection_rules: [{ type: 'required_reviewers' }],
          deployment_branch_policy: { protected_branches: true },
        }
      );
    if (path.includes('/commits/') && path.includes('/pulls')) return [pull];
    if (path.includes('/reviews')) return overrides.reviews ?? [approval];
    if (path.includes('/deployments?')) return overrides.deployments ?? [];
    if (path.includes('/actions/workflows/')) {
      const isE2E = path.includes('/e2e.yml/');
      return {
        workflow_runs: [
          {
            id: 1,
            run_attempt: 1,
            head_sha: isE2E ? head : sha,
            head_branch: 'main',
            status: 'completed',
            conclusion: overrides.conclusion ?? 'success',
            pull_requests: [{ number: 7 }],
          },
        ],
      };
    }
    throw new Error(`Unexpected request: ${path}`);
  };
}

describe('QA delivery gate', () => {
  it('accepts only the approved main revision with its successful checks', async () => {
    assert.deepEqual(await verifyDelivery({ repository: 'owner/repo', sha, get: fixture() }), {
      pull: 7,
      sha,
    });
  });
  it('rejects absent branch rules, unprotected QA, stale SHA, failed checks and duplicate deployments', async () => {
    for (const overrides of [
      { rules: [] },
      { environment: {} },
      { branch: head },
      { conclusion: 'failure' },
      { deployments: [{ id: 1 }] },
    ]) {
      await assert.rejects(
        verifyDelivery({ repository: 'owner/repo', sha, get: fixture(overrides) }),
      );
    }
  });
  it('rejects stale approval, self approval and later changes requested', () => {
    assert.equal(approvedReview([{ ...approval, commit_id: sha }], pull), false);
    assert.equal(approvedReview([{ ...approval, user: { login: 'author' } }], pull), false);
    assert.equal(
      approvedReview(
        [
          approval,
          { ...approval, state: 'CHANGES_REQUESTED', submitted_at: '2026-01-01T11:30:00Z' },
        ],
        pull,
      ),
      false,
    );
  });
});
