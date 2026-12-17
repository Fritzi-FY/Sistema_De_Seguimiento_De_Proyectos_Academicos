import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const source = readFileSync('.github/workflows/cd.yml', 'utf8');
const workflow = yaml.load(source);

test('QA triggers and gate reject other branches and events', () => {
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'));
  assert.deepEqual(workflow.on.workflow_run, {
    workflows: ['CI Baseline'],
    types: ['completed'],
    branches: ['main'],
  });
  const gate = workflow.jobs.gate;
  const trigger = gate.steps.find((step) => step.name === 'Reject unapproved triggers');
  for (const check of [
    'test "$REF" = refs/heads/main',
    'test "$EVENT" = workflow_run',
    'test "$UPSTREAM_EVENT" = push',
    'test "$UPSTREAM_RESULT" = success',
    'test "$UPSTREAM_BRANCH" = main',
  ])
    assert.ok(trigger.run.includes(check), check);
  assert.equal(gate.outputs.sha, '${{ steps.candidate.outputs.sha }}');
});

test('only gated QA deployment uses the verified candidate and artifact', () => {
  const job = workflow.jobs['deploy-qa'];
  assert.equal(job.needs, 'gate');
  assert.equal(job.environment, 'qa');
  assert.equal(job.env.CANDIDATE_SHA, '${{ needs.gate.outputs.sha }}');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  const steps = job.steps;
  assert.equal(
    steps.find((step) => step.uses === 'actions/checkout@v4').with.ref,
    '${{ needs.gate.outputs.sha }}',
  );
  assert.equal(
    steps.find((step) => step.name === 'Preserve validated artifact').with['include-hidden-files'],
    true,
  );
  assert.match(
    steps.find((step) => step.name === 'Deploy the verified artifact to QA').run,
    /wrangler deploy .*--no-bundle --config wrangler\.qa\.jsonc/,
  );
  assert.match(
    steps.find((step) => step.name === 'Recheck the artifact and main revision').run,
    /qa-artifact\.mjs verify/,
  );
  assert.match(
    steps.find((step) => step.name === 'Smoke test QA').env.BASE_URL,
    /^https:\/\/is488-api-qa\./,
  );
  assert.equal(
    steps.find((step) => step.name === 'Preserve sanitized deployment record').if,
    'always()',
  );
});

test('expressions use only the intended contexts and deployment credentials', () => {
  const expected = new Set([
    'steps.candidate.outputs.sha',
    'github.event_name',
    'github.ref',
    'github.event.workflow_run.event',
    'github.event.workflow_run.conclusion',
    'github.event.workflow_run.head_branch',
    'github.event.workflow_run.head_sha || github.sha',
    'github.token',
    'needs.gate.outputs.sha',
    'secrets.CLOUDFLARE_API_TOKEN',
    'secrets.CLOUDFLARE_ACCOUNT_ID',
    'runner.temp',
  ]);
  const expressions = [...source.matchAll(/\$\{\{\s*(.*?)\s*\}\}/g)].map((match) => match[1]);
  assert.deepEqual(new Set(expressions), expected);
  assert.doesNotMatch(source, /if:\s*.*secrets\./);
});
