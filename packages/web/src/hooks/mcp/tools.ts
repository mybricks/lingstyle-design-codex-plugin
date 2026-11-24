import { useSyncExternalStore } from 'react';
import { createFileTools } from './file-tools';

// 本文件的调用链：对话 → 宿主发现 WebMCP 工具 → execute → changeDemo
// → update 通知订阅者 → React 重新渲染当前面板。
// 工具就在这个页面内执行，不经过服务端 open_panel，也不创建新面板。

type DemoState = { count: number; color: string; lastAction: string; connection: string };
// 描述页面暴露给 Agent 的工具；这里仅声明示例用到的 WebMCP API 类型。
type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint: boolean };
  execute: (input: Record<string, unknown>) => Promise<unknown>;
};
type ModelContext = {
  registerTool: (tool: Tool, options?: { signal: AbortSignal }) => void | Promise<void>;
};

// 用模块级状态让 React 按钮和 WebMCP 回调访问同一份数据。
// 数据只属于当前页面实例；关闭面板后不会持久化。
let state: DemoState = { count: 0, color: '#5146e5', lastAction: '等待操作', connection: '正在检查 WebMCP…' };
const listeners = new Set<() => void>();
// 每次生成新对象，随后通知 React 读取新快照。
function update(patch: Partial<DemoState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
  return state;
}
// 所有修改共用这个入口：先校验参数，再一次性提交，避免部分更新。
// schema 用于告诉 Agent 参数格式；执行时仍需校验实际输入。
export function changeDemo(input: Record<string, unknown>, source = '界面') {
  const patch: Partial<DemoState> = {};
  if (input.count !== undefined) {
    if (!Number.isInteger(input.count) || Number(input.count) < 0 || Number(input.count) > 10000) {
      throw new Error('count 必须是 0 到 10000 的整数');
    }
    patch.count = Number(input.count);
  }
  if (input.color !== undefined) {
    if (typeof input.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(input.color)) {
      throw new Error('color 必须是 #RRGGBB 格式的颜色');
    }
    patch.color = input.color;
  }
  return update({ ...patch, lastAction: `${source}更新于 ${new Date().toLocaleTimeString()}` });
}
// 将模块状态接入 React。订阅时加入 listener，组件卸载时移除。
// update() 调用 listener 后，React 发现快照变了便重新渲染。
export function useDemo() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => state);
}

// 在模块加载时注册一次，不放进组件 effect，避免 StrictMode 重挂载导致重复注册。
// AbortSignal 用来撤销这一批工具；开发热更新时会清理旧注册。
const controller = new AbortController();
// document.modelContext 由支持 WebMCP 的宿主提供，不是我们创建的通信对象。
const modelContext = (document as Document & { modelContext?: ModelContext }).modelContext;
async function registerTools() {
  console.log('registerTools')
  if (typeof modelContext?.registerTool !== 'function') {
    update({ connection: '当前环境未提供 WebMCP；请在 ChatGPT 桌面端打开此面板' });
    return;
  }
  try {
    // 只读工具：返回调用当下的状态，手动操作产生的变化也能读到。
    await modelContext.registerTool({
      name: 'lingstyle_get_demo_state',
      description: 'Read the current counter and color in the already open Lingstyle side panel.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: async () => {
        console.log('lingstyle_get_demo_state:', { ...state })
        return { ...state }
      },
    }, { signal: controller.signal });
    // 修改工具：description 帮助 Agent 选择工具，inputSchema 描述允许的参数。
    await modelContext.registerTool({
      name: 'lingstyle_update_demo',
      description: 'Update the counter and/or preview color in the already open Lingstyle side panel. Updates this existing panel immediately.',
      inputSchema: {
        type: 'object',
        properties: {
          count: { type: 'integer', minimum: 0, maximum: 10000, description: 'New counter value' },
          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Preview color in #RRGGBB format' },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      // Agent 调用时，宿主执行当前页面里的这个函数。
      // changeDemo 更新 UI；返回值让 Agent 知道执行后的状态。
      execute: async (input) => {
        console.log('lingstyle_update_demo:input', input)
        if (input.count === undefined && input.color === undefined) throw new Error('请提供 count 或 color');
        console.log('lingstyle_update_demo:result', { ...changeDemo(input, '对话 WebMCP') })
        return { ...changeDemo(input, '对话 WebMCP') };
      },
    }, { signal: controller.signal });
    for (const tool of createFileTools()) {
      await modelContext.registerTool(tool, { signal: controller.signal });
    }
    update({ connection: 'WebMCP 已就绪 · 已注册 5 个工具' });
  } catch (error) {
// 若第二个工具注册失败，也撤销前面已注册的工具。
    controller.abort();
    update({ connection: `WebMCP 注册失败：${error instanceof Error ? error.message : String(error)}` });
  }
}
// MCP 模块加载时立即尝试注册，不依赖路由页面挂载；普通浏览器会显示不支持的提示。
void registerTools();
if (import.meta.hot) import.meta.hot.dispose(() => controller.abort());
