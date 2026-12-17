import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { approvedOwnerReview, approvedReview, verifyDelivery } from './qa-delivery-gate.mjs';

const sha = 'a'.repeat(40);
const head = 'b'.repeat(40);
const pull = {
  number: 7,
  merged_at: '2026-01-01T12:00:00Z',
  merge_commit_sha: sha,
  base: { ref: 'main', repo: { id: 101 } },
  head: { sha: head, ref: 'fix/e2e', repo: { id: 101 } },
  user: { login: 'author', id: 42 },
};
const ownerReview = {
  user: { id: 42 },
  body: `IS488 OWNER REVIEW APPROVED ${head}`,
  created_at: '2026-01-01T11:00:00Z',
  updated_at: '2026-01-01T11:00:00Z',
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
    if (path.endsWith('/issues/7/comments?per_page=100'))
      return overrides.comments ?? [ownerReview];
    if (path === '/repos/owner/repo') return { owner: { id: 42 } };
    if (path.includes('/deployments?')) return overrides.deployments ?? [];
    if (path.includes('/actions/workflows/')) {
      const isE2E = path.includes('/e2e.yml/');
      return {
        workflow_runs: [
          {
            id: 1,
            run_attempt: 1,
            head_sha: isE2E ? head : sha,
            head_branch: isE2E ? 'fix/e2e' : 'main',
            event: isE2E ? 'pull_request' : 'push',
            head_repository: { id: 101 },
            repository: { id: 101 },
            status: 'completed',
            conclusion: overrides.conclusion ?? 'success',
            pull_requests: overrides.runPulls ?? [{ number: 7 }],
            ...(isE2E ? overrides.e2eRun : {}),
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
  it('accepts an exact owner review of the PR head and rejects invalid evidence', async () => {
    assert.deepEqual(
      await verifyDelivery({ repository: 'owner/repo', sha, get: fixture({ reviews: [] }) }),
      {
        pull: 7,
        sha,
      },
    );
    for (const comment of [
      { ...ownerReview, body: `IS488 OWNER REVIEW APPROVED ${sha}` },
      { ...ownerReview, user: { id: 43 } },
      { ...ownerReview, updated_at: '2026-01-01T12:01:00Z' },
    ]) {
      assert.equal(approvedOwnerReview([comment], pull, 42), false);
    }
    assert.equal(approvedOwnerReview([ownerReview], pull, undefined), false);
    await assert.rejects(
      verifyDelivery({
        repository: 'owner/repo',
        sha,
        get: fixture({ reviews: [], comments: [] }),
      }),
    );
  });
  it('accepts the solo policy only with a pull request rule and all required checks', async () => {
    const rules = [
      { type: 'pull_request', parameters: { required_approving_review_count: 0 } },
      {
        type: 'required_status_checks',
        parameters: { required_status_checks: contexts.map((context) => ({ context })) },
      },
    ];
    await verifyDelivery({ repository: 'owner/repo', sha, get: fixture({ rules, reviews: [] }) });
    await assert.rejects(
      verifyDelivery({
        repository: 'owner/repo',
        sha,
        get: fixture({ rules: rules.slice(1), reviews: [] }),
      }),
    );
  });
  it('does not allow an owner statement to override a request for changes', async () => {
    await assert.rejects(
      verifyDelivery({
        repository: 'owner/repo',
        sha,
        get: fixture({ reviews: [{ ...approval, state: 'CHANGES_REQUESTED' }] }),
      }),
      /requested changes/,
    );
  });
  it('accepts a successful E2E with an empty PR list only when run identity matches', async () => {
    await verifyDelivery({ repository: 'owner/repo', sha, get: fixture({ runPulls: [] }) });
    for (const e2eRun of [
      { event: 'push' },
      { head_sha: sha },
      { head_branch: 'fix/other' },
      { head_repository: { id: 102 } },
      { repository: { id: 102 } },
      { pull_requests: [{ number: 8 }] },
      { pull_requests: null },
      { conclusion: 'failure' },
    ]) {
      await assert.rejects(
        verifyDelivery({ repository: 'owner/repo', sha, get: fixture({ runPulls: [], e2eRun }) }),
      );
    }
  });
});
