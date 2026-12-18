import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const currentDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(currentDir, "..", "..", "..");

test("deploy-pages.yml defines official GitHub Pages build/deploy pipeline with minimal permissions and concurrency", () => {
  const workflowPath = join(repoRoot, ".github", "workflows", "deploy-pages.yml");
  const workflow = readFileSync(workflowPath, "utf8");

  // Triggers: push on master/main + manual dispatch
  assert.match(workflow, /on:/);
  assert.match(workflow, /push:/);
  assert.match(workflow, /master/);
  assert.match(workflow, /workflow_dispatch:/);

  // Minimal required permissions for GitHub Pages via Actions
  assert.match(workflow, /permissions:/);
  assert.match(workflow, /contents:\s*read/);
  assert.match(workflow, /pages:\s*write/);
  assert.match(workflow, /id-token:\s*write/);

  // Concurrency guard without cancelling active deploys
  assert.match(workflow, /concurrency:/);
  assert.match(workflow, /group:\s*["']?pages["']?/);
  assert.match(workflow, /cancel-in-progress:\s*false/);

  // Build job steps on Node 24
  assert.match(workflow, /node-version:\s*["']?24["']?/);
  assert.match(workflow, /npm --prefix web ci/);
  assert.match(workflow, /npm --prefix web run typecheck/);
  assert.match(workflow, /npm --prefix web test/);
  assert.match(workflow, /npm --prefix web run build/);
  assert.match(workflow, /actions\/configure-pages@v\d+/);
  assert.match(workflow, /actions\/upload-pages-artifact@v\d+/);
  assert.match(workflow, /path:\s*web\/dist/);

  // Deploy job targeting github-pages environment
  assert.match(workflow, /needs:\s*build/);
  assert.match(workflow, /name:\s*github-pages/);
  assert.match(workflow, /actions\/deploy-pages@v\d+/);
});

test("README.md documents local setup, War Room features, API gear + CORS, and GitHub Pages Actions deploy", () => {
  const readmePath = join(repoRoot, "README.md");
  const readme = readFileSync(readmePath, "utf8");

  assert.match(readme, /OpsPilot/i);
  assert.match(readme, /npm run dev/);
  assert.match(readme, /npm run web:dev/);
  assert.match(readme, /\/opspilot\//);
  assert.match(readme, /Ver raciocínio/i);
  assert.match(readme, /202/);
  assert.match(readme, /engrenagem/i);
  assert.match(readme, /CORS_ORIGIN/);
  assert.match(readme, /GitHub Pages/i);
  assert.match(readme, /GitHub Actions/i);
  assert.match(readme, /\.github\/workflows\/deploy-pages\.yml/);
  assert.match(readme, /upload-pages-artifact/);
  assert.match(readme, /deploy-pages/);
});
