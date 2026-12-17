import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import console from 'node:console';

const [deploymentFile, versionId, sha, digest, output] = process.argv.slice(2);
if (
  !/^[0-9a-f-]{36}$/i.test(versionId ?? '') ||
  !/^[0-9a-f]{40}$/.test(sha ?? '') ||
  !/^[0-9a-f]{64}$/.test(digest ?? '')
) {
  throw new Error('Invalid deployment metadata');
}
const deployments = JSON.parse(await readFile(deploymentFile, 'utf8'));
const matches = deployments.filter((item) =>
  item.versions?.some((version) => version.version_id === versionId && version.percentage === 100),
);
if (matches.length !== 1)
  throw new Error('Unable to confirm a unique 100% deployment for the uploaded version');
const item = matches[0];
const newest = [...deployments].sort((a, b) => b.created_on.localeCompare(a.created_on))[0];
if (newest?.id !== item.id) throw new Error('Uploaded version is not the latest deployment');
const record = {
  sha,
  buildSha256: digest,
  workerVersionId: versionId,
  deploymentId: item.id,
  deployedAt: item.created_on,
  environment: 'qa',
  workflowRun: `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
};
await writeFile(output, JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record, null, 2));
