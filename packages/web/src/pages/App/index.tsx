import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMcp } from '../../hooks/mcp'
import { callProjectTool, type Project } from '../../hooks/mcp/projects'
import styles from './index.module.less'
import { isDevPreview } from '../../dev-preview'
import buildDomChipInfo from '../../helper/dom/buildDomChipInfo'
import { formatAppConfig, updateDesignerContext } from '../../hooks/mcp/model-context'
import { CodexAgent } from '../../hooks/mcp/codex-agent'
import babelPlugins from './babelPlugins'

const Designer = (window as any).mybricks.SPADesigner
const AIPlugin = (window as any).MyBricksPluginAI.default

export default function App() {
  const designerRef = useRef<{ dump: () => unknown | Promise<unknown> } | null>(null)
  const { client, projectId, sessionId, status } = useMcp()
  // 插件只创建一次，连接回调需要读取最新的 MCP 状态。
  const connectionRef = useRef({ client, projectId, sessionId })
  connectionRef.current = { client, projectId, sessionId }
  const [searchParams] = useSearchParams()
  const targetProjectId = searchParams.get('projectId')
  const [loadedProject, setLoadedProject] = useState<Pick<Project, 'id' | 'title'> | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const exportPending = useRef(false)

  const exportProject = async () => {
    if (exportPending.current) return
    exportPending.current = true
    setExporting(true)
    setExportError('')
    try {
      if (!client?.getHostCapabilities()?.downloadFile) throw new Error('当前宿主不支持文件下载')
      if (!designerRef.current) throw new Error('设计器尚未就绪')
      const data = await designerRef.current.dump()
      if (data == null) throw new Error('设计器未返回有效的项目数据')
      const text = typeof data === 'string' ? data : JSON.stringify(data)
      if (text === undefined) throw new Error('项目数据无法导出为 JSON')
      const title = loadedProject?.id === targetProjectId ? loadedProject.title : 'project'
      const filename = `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'project'}_${Date.now()}.ui`
      const result = await client.downloadFile({
        contents: [{
          type: 'resource',
          resource: {
            uri: `file:///${encodeURIComponent(filename)}`,
            mimeType: 'application/json',
            text,
          },
        }],
      })
      if (result.isError) throw new Error('下载未完成，可能已取消或被宿主拒绝')
    } catch (error) {
      setExportError(error instanceof Error ? error.message : '导出失败，请重试')
    } finally {
      exportPending.current = false
      setExporting(false)
    }
  }

  const autoSave = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let pendingDesigner: typeof designerRef.current = null
    let saves = Promise.resolve()

    const flush = () => {
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
      const designer = pendingDesigner
      pendingDesigner = null
      if (!designer || !client || !projectId) return

      // 立即捕获当前设计器的数据，写入按编辑顺序执行。
      const data = Promise.resolve().then(() => designer.dump())
      // 排队期间也处理 dump 的拒绝，避免未处理的 Promise rejection。
      void data.catch(() => {})
      saves = saves.then(async () => {
        const dump = await data
        if (dump == null) throw new Error('设计器未返回有效的项目数据')
        await callProjectTool(client, 'lingstyle_projects_update', { projectId, data: dump })
      }).catch((error) => {
        console.error('自动保存项目失败', error)
      })
    }

    return {
      schedule: () => {
        if (isDevPreview || !client || !projectId || projectId !== targetProjectId) return
        pendingDesigner = designerRef.current
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(flush, 500)
      },
      flush,
    }
  }, [client, projectId, targetProjectId])

  // 离开页面或切换项目时，保存尚在防抖等待中的编辑。
  useEffect(() => () => autoSave.flush(), [autoSave])

  useEffect(() => {
    document.title = loadedProject?.id === targetProjectId ? loadedProject.title : 'Lingstyle'
    return () => { document.title = 'Lingstyle' }
  }, [loadedProject, targetProjectId])

  useEffect(() => {
    const aiCode = ((window as any).__IS_AICODE__ ??= {})
    aiCode.designerRef = designerRef

    return () => {
      if (aiCode.designerRef === designerRef) {
        delete aiCode.designerRef
      }
    }
  }, [])

  const aiPlugin = useMemo(() => {
    let canvasUpdate = (_appConfig: any) => {}
    return AIPlugin({ // 这个要memo，回来处理下
      createAgent: (options: any, _componentId: unknown, context: any) => {
        console.log("createAgent:options", options)
        return new CodexAgent(options, () => connectionRef.current, context.refreshVirtualFiles, designerRef)
      },
      // promptSections,
      // user,
      // key,
      // plugins,
      // tools: [
      //   ...getTools({
      //     requestAI: params => {
      //       const comId = Object.keys(
      //         designerRef.current?.toJSON()?.scenes?.[0]?.coms,
      //       )[0]
      //       return aiPlugin.controller.requestAI(comId, params)
      //     },
      //   }),
      // ],
      componentRuntime: {
        mode: 'prototype',
        // disableDataSourceValidation: true,
        // mode: 'prototype',
        // mode: 'local-iframe',
        workspace: {},
        getDependencies: () => {
          // return {}
          // const dependencies = getDependencies()
          return {
            // ...dependencies,
            _: {
              version: '1.0.0',
              module: {
                defineAppConfig(appConfig: any) {
                  console.log('appConfig', appConfig)
                  canvasUpdate(appConfig)
                  const { client, projectId, sessionId } = connectionRef.current
                  if (client && sessionId && projectId && projectId === targetProjectId) {
                    void updateDesignerContext(client, sessionId, 'app-config', formatAppConfig(appConfig)).catch((error) => {
                      console.error('同步应用配置上下文失败', error)
                    })
                  }
                },
              },
              excludeFromPrompt: true,
            },
          }
        },
        babelPlugins: babelPlugins(),
        canvas: {
          update: (fn: any) => {
            canvasUpdate = fn
          },
        },
        eslint: {
          globals: {
            defineAppConfig: 'readonly',
          },
        },
        initialFiles2: [
          {
            fileName: 'app.config.ts',
            source: decodeURIComponent(`export default defineAppConfig({
  viewports: [
    { id: "desktop", label: "PC", width: 1440 },
    { id: "tablet", label: "平板", width: 768 },
    { id: "mobile", label: "手机", width: 390 },
  ],
  breakpoints: [
    { id: "tablet", media: { maxWidth: 900 } },
    { id: "mobile", media: { maxWidth: 600 } },
  ],
})
`)
          }
        ]
      },
    })
  }, [])

  useEffect(() => {
    if (!client || !sessionId || !projectId || projectId !== targetProjectId) return
    const context = aiPlugin.controller.getContext()
    const updateFocus = (element?: Element | null) => {
      const canvasTag = element?.getAttribute('data-canvas-tag')
      const match = canvasTag?.match(/^(page|popup):(.+):([^:]+)$/)
      const text = element
        ? match
          ? `当前聚焦${match[1] === 'page' ? '页面' : '弹窗'}：${match[3]}\n文件路径：${match[2]}`
          : buildDomChipInfo(element)
        : undefined

      void updateDesignerContext(client, sessionId, 'focus', text ?? '').catch((error) => {
        console.error('同步聚焦上下文失败', error)
      })
    }
    const onFocus = (info?: { focusArea?: { ele?: Element | null } }) => {
      updateFocus(info?.focusArea?.ele)
    }
    const dispose = context.events.on('focus', onFocus)
    onFocus(context.currentFocus)

    return () => {
      dispose()
      updateFocus()
    }
  }, [aiPlugin, client, projectId, sessionId, targetProjectId])

  if (!isDevPreview && (!targetProjectId || !client || !projectId)) {
    return <main style={{ padding: 24, fontFamily: 'system-ui', fontSize: 12 }}>
      <p role="status">{targetProjectId ? status : '请先选择一个项目。'}</p>
      <Link to="/">返回项目列表</Link>
    </main>
  }
  
  return (
    <div className={styles.root}>
      <Designer
        key={targetProjectId}
        ref={designerRef}
        config={{
          aiView: {
            showDialog: false
          },
          vibeCoding: {
            for: 'pd',
            useIframe: false,
            // codeSegments: createBuiltinCodeSegmentGroups(),
          },
          comLibLoader: async function() {
            // return ['http://localhost:20000/comlib.js']
            return ['https://p4-ec.ecukwai.com/kos/nlav11092/vibe-coding/comlib/2.1.99/edit.62b1610f1b263dcc.js']
          },
          pageContentLoader: async function() {
            // 本地预览不读取项目数据，返回 null 让设计器初始化空白页面。
            if (isDevPreview || !client || !projectId) return null
            const project = await callProjectTool<Project>(client, 'lingstyle_projects_get', { projectId })
            setLoadedProject({ id: project.id, title: project.title })
            return project.data
          },
          editView: {},
          toplView: {},
          geoView: {
            scenes: {
              adder: [{
                type: "normal",
                title: "AI 页面",
                template: { namespace: "mybricks.basic-comlib.ai-mix", deletable: false, asRoot: true },
                widthAuto: true
              }]
            }
          },
          plugins: [aiPlugin],
          toolbar: () => <div className={styles.toolbar}>
            <button className={styles.exportButton} type="button" disabled={exporting} onClick={() => void exportProject()}>
              {exporting ? '正在导出…' : '导出'}
            </button>
            {exportError && <span role="alert">{exportError}</span>}
          </div>
        }}
        onEdit={autoSave.schedule}
      />
    </div>
  )
}
