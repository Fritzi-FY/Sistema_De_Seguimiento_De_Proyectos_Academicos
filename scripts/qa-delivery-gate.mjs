import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';
import console from 'node:console';

const { fetch, AbortSignal } = globalThis;

const requiredWorkflows = ['ci.yml', 'security-and-contracts.yml'];

export function approvedReview(reviews, pull) {
  const latest = new Map();
  for (const review of reviews) {
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
    if (!review.submitted_at || review.submitted_at > pull.merged_at) continue;
    const key = review.user?.login;
    if (!key || key === pull.user?.login) continue;
    const previous = latest.get(key);
    if (!previous || previous.submitted_at < review.submitted_at) latest.set(key, review);
  }
  return [...latest.values()].some(
    (review) => review.state === 'APPROVED' && review.commit_id === pull.head.sha,
  );
}

export function approvedOwnerReview(comments, pull, ownerId) {
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0) return false;
  return comments.some(
    (comment) =>
      comment.user?.id === ownerId &&
      comment.user?.id === pull.user?.id &&
      comment.body === `IS488 OWNER REVIEW APPROVED ${pull.head.sha}` &&
      comment.created_at &&
      comment.updated_at &&
      comment.created_at <= pull.merged_at &&
      comment.updated_at <= pull.merged_at,
  );
}

export function latestRun(runs, predicate) {
  return runs.filter(predicate).sort((a, b) => b.id - a.id || b.run_attempt - a.run_attempt)[0];
}

export async function verifyDelivery({ repository, sha, get, wait = delay }) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid full commit SHA');
  const base = `/repos/${repository}`;
  const branch = await get(`${base}/branches/main`);
  if (branch.commit.sha !== sha) throw new Error('Candidate is not the current main SHA');
  const rules = await get(`${base}/rules/branches/main?per_page=100`);
  const reviewRule = rules.find((rule) => rule.type === 'pull_request');
  const checkRule = rules.find((rule) => rule.type === 'required_status_checks');
  const requiredContexts = new Set(
    checkRule?.parameters?.required_status_checks?.map((check) => check.context) ?? [],
  );
  const requiredNames = [
    'Validate OpenSpec Specifications',
    'Code Quality and Build Gates',
    'PostgreSQL ephemeral integration (25 SQL cases)',
    'Secret Scan, Dependency Audit, and OpenAPI/Cache Contracts',
    'Consolidated Playwright E2E (PostgreSQL 18 + Workerd/SessionFetch)',
  ];
  if (!reviewRule || !requiredNames.every((name) => requiredContexts.has(name))) {
    throw new Error('Main lacks the required review and status-check rules');
  }
  const environment = await get(`${base}/environments/qa`);
  if (
    !environment.protection_rules?.some((rule) => rule.type === 'required_reviewers') ||
    environment.deployment_branch_policy?.protected_branches !== true
  ) {
    throw new Error('QA environment is not protected by reviewers and protected branches');
  }
  const pulls = await get(`${base}/commits/${sha}/pulls?per_page=100`);
  const matches = pulls.filter(
    (pull) => pull.merged_at && pull.base.ref === 'main' && pull.merge_commit_sha === sha,
  );
  if (matches.length !== 1) throw new Error('Candidate must be the merge of one main pull request');
  const pull = matches[0];
  const reviews = await get(`${base}/pulls/${pull.number}/reviews?per_page=100`);
  const latestReviews = new Map();
  for (const review of reviews) {
    if (!review.user?.login || !review.submitted_at || review.submitted_at > pull.merged_at)
      continue;
    if (!['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) continue;
    const previous = latestReviews.get(review.user.login);
    if (!previous || previous.submitted_at < review.submitted_at) {
      latestReviews.set(review.user.login, review);
    }
  }
  if ([...latestReviews.values()].some((review) => review.state === 'CHANGES_REQUESTED')) {
    throw new Error('A reviewer requested changes before merge');
  }
  if (!approvedReview(reviews, pull)) {
    const repo = await get(base);
    const comments = await get(`${base}/issues/${pull.number}/comments?per_page=100`);
    if (!approvedOwnerReview(comments, pull, repo.owner?.id)) {
      throw new Error('No current human review for the merged PR head');
    }
  }

  for (let attempt = 0; attempt < 30; attempt++) {
    const results = await Promise.all(
      requiredWorkflows.map((workflow) =>
        get(`${base}/actions/workflows/${workflow}/runs?event=push&head_sha=${sha}&per_page=100`),
      ),
    );
    const current = results.map(({ workflow_runs }) =>
      latestRun(workflow_runs, (run) => run.head_sha === sha && run.head_branch === 'main'),
    );
    if (current.some((run) => run?.status === 'completed' && run.conclusion !== 'success')) {
      throw new Error('A required main workflow failed');
    }
    if (current.every((run) => run?.status === 'completed' && run.conclusion === 'success')) break;
    if (attempt === 29) throw new Error('Required main workflows were not all successful');
    await wait(20_000);
  }
  const e2e = await get(
    `${base}/actions/workflows/e2e.yml/runs?event=pull_request&head_sha=${pull.head.sha}&per_page=100`,
  );
  const run = latestRun(
    e2e.workflow_runs,
    (item) =>
      item.event === 'pull_request' &&
      item.head_sha === pull.head.sha &&
      typeof pull.head.ref === 'string' &&
      item.head_branch === pull.head.ref &&
      Number.isSafeInteger(pull.head.repo?.id) &&
      pull.head.repo.id > 0 &&
      item.head_repository?.id === pull.head.repo.id &&
      Number.isSafeInteger(pull.base.repo?.id) &&
      pull.base.repo.id > 0 &&
      item.repository?.id === pull.base.repo?.id &&
      Array.isArray(item.pull_requests) &&
      (item.pull_requests.length === 0 ||
        item.pull_requests.some((pr) => pr.number === pull.number)),
  );
  if (!run || run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error('The approved PR head lacks a successful E2E workflow');
  }
  const existing = await get(`${base}/deployments?sha=${sha}&environment=qa&per_page=100`);
  if (existing.length)
    throw new Error('A QA deployment for this SHA already exists; reconcile before retry');
  if ((await get(`${base}/branches/main`)).commit.sha !== sha) {
    throw new Error('Main advanced during verification');
  }
  return { pull: pull.number, sha };
}

if (process.argv[1]?.endsWith('qa-delivery-gate.mjs')) {
  const { GITHUB_REPOSITORY: repository, CANDIDATE_SHA: sha, GH_TOKEN: token } = process.env;
  if (!repository || !sha || !token) throw new Error('Missing delivery gate configuration');
  const get = async (path) => {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`GitHub API request failed: ${response.status}`);
    const next = response.headers.get('link');
    if (next && /rel="next"/.test(next))
      throw new Error('Paginated gate result requires manual review');
    return response.json();
  };
  await verifyDelivery({ repository, sha, get });
  console.log(`QA delivery gate passed for ${sha}`);
}
