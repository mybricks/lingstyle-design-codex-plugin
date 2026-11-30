import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  entryPoints: [new URL('../../web/src/hooks/mcp/model-context.ts', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { registerDesignerContext, updateDesignerContext } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const updates = [];
let release;
const client = {
  async updateModelContext({ content }) {
    const text = content[0].text;
    if (text.includes('projectId: project-a')) await new Promise((resolve) => { release = resolve; });
    updates.push(text);
  },
};
const home = registerDesignerContext(client, 'session-one', null);
await home.ready;
assert.match(updates.at(-1), /sessionId: session-one/);
assert.match(updates.at(-1), /先在 Lingstyle 应用中选择或创建项目/);
home.dispose();
const first = registerDesignerContext(client, 'session-one', 'project-a');
await Promise.resolve();
assert.equal(typeof release, 'function');
first.dispose();
const backHome = registerDesignerContext(client, 'session-one', null);
release();
await first.ready;
await backHome.ready;
assert.match(updates.at(-1), /当前未选择项目/);
assert.doesNotMatch(updates.at(-1), /project-a/);
backHome.dispose();
const second = registerDesignerContext(client, 'session-one', 'project-b');
await second.ready;
await updateDesignerContext(client, 'session-one', 'focus', 'focus-b');
assert.match(updates.at(-1), /projectId: project-b/);
assert.match(updates.at(-1), /focus-b/);
assert.match(updates.at(-1), /无需传入 projectId/);
assert.doesNotMatch(updates.at(-1), /project-a/);
const count = updates.length;
await updateDesignerContext(client, 'other-session', 'focus', 'wrong');
assert.equal(updates.length, count);
second.dispose();
await updateDesignerContext(client, 'session-one', 'focus', 'disposed');
assert.equal(updates.length, count);
console.log('Model context smoke passed: home, project selection, in-flight updates, project switching, session isolation');
