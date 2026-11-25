export type SandboxFile = { path: string; content: string };

// 与组件库 sandbox 的 getFiles、updateFiles、deleteFiles 保持一致。
export type SandboxFileHelpers = {
  getFiles: () => Promise<SandboxFile[]>;
  updateFiles: (files: SandboxFile[]) => Promise<void>;
  deleteFiles: (paths: string[]) => Promise<void>;
};

function getHelpers<K extends keyof SandboxFileHelpers>(method: K): SandboxFileHelpers {
  const helpers = (window as Window & {
    _sandbox_?: { helpers?: SandboxFileHelpers };
  })._sandbox_?.helpers;
  if (typeof helpers?.[method] !== 'function') {
    throw new Error('设计器文件接口尚未就绪，请先打开设计面板并等待初始化完成');
  }
  return helpers;
}

export function createFileTools(saveProject: () => Promise<void>) {
  return [
    {
      name: 'lingstyle_get_files',
      description: '读取当前 Lingstyle 设计器的全部文件，返回包含 path 和 content 的数组。',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: async (_input: Record<string, unknown>) => {
        return getHelpers('getFiles').getFiles()
      },
    },
    {
      name: 'lingstyle_update_files',
      description: '批量写入当前 Lingstyle 设计器文件；已有路径覆盖内容，新路径创建文件。content 是完整文件内容。',
      inputSchema: {
        type: 'object',
        properties: {
          files: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string', minLength: 1 }, content: { type: 'string' } },
              required: ['path', 'content'],
              additionalProperties: false,
            },
          },
        },
        required: ['files'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: async (input: Record<string, unknown>) => {
        if (!Array.isArray(input.files)) throw new Error('files 必须是文件数组');
        const files = input.files.map((file: unknown): SandboxFile => {
          if (typeof file !== 'object' || file === null ||
              !('path' in file) || typeof file.path !== 'string' || !file.path.trim() ||
              !('content' in file) || typeof file.content !== 'string') {
            throw new Error('每个文件必须包含非空字符串 path 和字符串 content');
          }
          return { path: file.path, content: file.content };
        });
        await getHelpers('updateFiles').updateFiles(files);
        await saveProject();
        return { paths: files.map((file) => file.path) };
      },
    },
    {
      name: 'lingstyle_delete_files',
      description: '按路径批量删除当前 Lingstyle 设计器中的文件。',
      inputSchema: {
        type: 'object',
        properties: { paths: { type: 'array', items: { type: 'string', minLength: 1 } } },
        required: ['paths'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: async (input: Record<string, unknown>) => {
        if (!Array.isArray(input.paths) ||
            !input.paths.every((path: unknown) => typeof path === 'string' && path.trim())) {
          throw new Error('paths 必须是非空文件路径字符串组成的数组');
        }
        const paths = [...input.paths] as string[];
        await getHelpers('deleteFiles').deleteFiles(paths);
        await saveProject();
        return { paths };
      },
    },
  ];
}
