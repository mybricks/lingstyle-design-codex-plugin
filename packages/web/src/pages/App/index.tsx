// import React, { useState } from 'react';
// import { changeDemo, useDemo, useMcp } from '../../hooks/mcp';
// import styles from './App.module.less';

// console.log('React', React)

// export default function App() {
//   // 订阅共享状态；WebMCP 回调或手动操作修改它时，这个组件都会刷新。
//   const { count, color, lastAction, connection } = useDemo();
//   const { client, status, setStatus } = useMcp();
//   const [sending, setSending] = useState(false);

//   // 反向通信示例：用户点击按钮，把一条消息发送到当前对话。
//   async function sendSquareMessage() {
//     if (!client || sending) return;
//     const message = `计算${count}的平方`;
//     setSending(true);
//     try {
//       const result = await client.sendMessage({
//         role: 'user',
//         content: [{ type: 'text', text: message }],
//       });
//       setStatus(result.isError ? '客户端未接受消息，请重试' : `已发送：${message}`);
//     } catch {
//       setStatus('消息发送失败，请重试');
//     } finally {
//       setSending(false);
//     }
//   }

//   return (
//     <main className={styles.page}>
//       <section className={styles.card}>
//         <p className={styles.eyebrow}>LINGSTYLE DESIGN</p>
//         <h1>通过对话控制当前面板</h1>
//         <p>试着在对话中说：把 Lingstyle 面板计数设为 42，颜色改为 #16a34a。</p>
//         <p role="status">{status}</p>
//         <p role="status">{connection}</p>
//         <div className={styles.preview} style={{ backgroundColor: color }}>
//           <strong>{count}</strong><span>{color}</span>
//         </div>
//         <p>{lastAction}</p>
//         <label>预览颜色 <input aria-label="预览颜色" type="color" value={color} onChange={(event) => changeDemo({ color: event.target.value })} /></label>
//         <button onClick={() => changeDemo({ count: Math.min(10000, count + 1) })}>
//           点击次数：{count}
//         </button>
//         <button disabled={!client || sending} onClick={sendSquareMessage}>
//           {sending ? '正在发送…' : `计算${count}的平方`}
//         </button>
//       </section>
//     </main>
//   );
// }

import React, { useMemo, useRef, useState } from 'react'
import { useMcp } from '../../hooks/mcp'
import { updateDesignerContext } from '../../hooks/mcp/model-context'
import styles from './index.module.less'

// [TEMP] 临时测试
import { createTestAIPluginParams } from './test-ai'

const Designer = (window as any).mybricks.SPADesigner
const AIPlugin = (window as any).MyBricksPluginAI.default


export default function App() {
  const designerRef = useRef(null)
  const { client, setStatus } = useMcp()
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)

  async function sendMessage() {
    if (!client || sendingRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await updateDesignerContext(client)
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
        // canvas: {
        //   update: (fn: (appConfig) => void) => {
        //     canvasUpdate = fn
        //   },
        // },
        eslint: {
          globals: {
            defineAppConfig: 'readonly',
          },
        },
        // getUserContextMessage() {
        //   return [formatAppConfig(context.appConfig)]
        // },
      },
      ...createTestAIPluginParams()
    })
  }, [])

  console.log('styles', styles)
  
  return (
    <div className={styles.root}>
      <Designer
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
            return null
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
              <button type="button" disabled={!client || sending} onClick={sendMessage}>
                {sending ? '发送中…' : '按钮'}
              </button>
            )
          }
        }}
      />
    </div>
  )
}
