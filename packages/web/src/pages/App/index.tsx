import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMcp } from '../../hooks/mcp'
import { callProjectTool, type Project } from '../../hooks/mcp/projects'
import styles from './index.module.less'

// [TEMP] 临时测试
// import { createTestAIPluginParams } from './test-ai'

const Designer = (window as any).mybricks.SPADesigner
const AIPlugin = (window as any).MyBricksPluginAI.default


export default function App() {
  const designerRef = useRef(null)
  const { client, projectId, status, setStatus } = useMcp()
  const [searchParams] = useSearchParams()
  const targetProjectId = searchParams.get('projectId')
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const [loadedProject, setLoadedProject] = useState<Pick<Project, 'id' | 'title'> | null>(null)

  useEffect(() => {
    document.title = loadedProject?.id === targetProjectId ? loadedProject.title : 'Lingstyle Design'
    return () => { document.title = 'Lingstyle Design' }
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

  async function sendMessage() {
    if (!client || !projectId || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      const result = await client.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: '写一个 Claude 风格的登录页，入口文件为 index.tsx，仅使用原生 html 标签 + *.module.less 来实现' }],
      })
      setStatus(result.isError ? '客户端未接受消息，请重试' : '消息已发送')
    } catch {
      setStatus('消息发送失败，请重试')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  const aiPlugin = useMemo(() => {
    return AIPlugin({ // 这个要memo，回来处理下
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
          return {}
          // const dependencies = getDependencies()
          // return {
          //   ...dependencies,
          //   _: {
          //     version: '1.0.0',
          //     module: {
          //       defineAppConfig(appConfig) {
          //         context.appConfig = appConfig
          //         canvasUpdate(appConfig)
          //       },
          //     },
          //     excludeFromPrompt: true,
          //   },
          // }
        },
        // babelPlugins: babelPlugins({ context }),
        canvas: {
          update: (fn: any) => {
            console.log('canvas.update', fn)
            // canvasUpdate = fn
          },
        },
        eslint: {
          globals: {
            defineAppConfig: 'readonly',
          },
        },
        // getUserContextMessage() {
        //   return [formatAppConfig(context.appConfig)]
        // },
      },
      // ...createTestAIPluginParams()
    })
  }, [])

  if (!targetProjectId || !client || !projectId) {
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
          vibeCoding: {
            for: 'pd',
            useIframe: false,
            // codeSegments: createBuiltinCodeSegmentGroups(),
          },
          comLibLoader: async function() {
            // return ['http://localhost:20000/comlib.js']
            return ['https://p4-ec.ecukwai.com/kos/nlav11092/vibe-coding/comlib/2.1.93/edit.4c671a322208556a.js']
          },
          pageContentLoader: async function() {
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
          toolbar: () => {
            return (
              <button type="button" disabled={!client || !projectId || sending} onClick={sendMessage}>
                {sending ? '发送中…' : '按钮'}
              </button>
            )
          }
        }}
      />
    </div>
  )
}
