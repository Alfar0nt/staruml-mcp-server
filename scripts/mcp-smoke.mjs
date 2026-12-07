// MCP smoke test: spawns the built server over stdio and calls every tool.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const transport = new StdioClientTransport({ command: process.execPath, args: ['build/index.js'] })
const client = new Client({ name: 'smoke', version: '0.0.0' })
let failures = 0
const check = (name, ok, detail) => {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' | ' + detail : ''))
  if (!ok) failures++
}

try {
  await client.connect(transport)

  const all = await client.callTool({ name: 'get_all_diagrams_info', arguments: {} })
  const allText = all.content?.[0]?.text || ''
  check('get_all_diagrams_info', !all.isError && allText.includes('"id"'), allText.slice(0, 80))

  const cur = await client.callTool({ name: 'get_current_diagram_info', arguments: {} })
  check('get_current_diagram_info', !cur.isError, (cur.content?.[0]?.text || '').slice(0, 80))

  const generated = await client.callTool({ name: 'generate_diagram', arguments: { code: 'classDiagram\n  class A\n  class B\n  A <|-- B\n' } })
  check('generate_diagram', !generated.isError, (generated.content?.[0]?.text || '').slice(0, 80))

  const all2 = await client.callTool({ name: 'get_all_diagrams_info', arguments: {} })
  const ids = [...(all2.content?.[0]?.text || '').matchAll(/"id":"([^"]+)"/g)].map((m) => m[1])
  const image = await client.callTool({ name: 'get_diagram_image_by_id', arguments: { diagramId: ids.at(-1) } })
  const block = image.content?.find((c) => c.type === 'image')
  check('get_diagram_image_by_id', !image.isError && block?.mimeType === 'image/png' && (block?.data || '').length > 1000, block?.mimeType + ' ' + (block?.data || '').length + 'B')

  const script = await client.callTool({ name: 'execute_script', arguments: { code: '6 * 7' } })
  check('execute_script', !script.isError && (script.content?.[0]?.text || '').includes('42'), (script.content?.[0]?.text || '').replace(/\n/g, ' ').slice(0, 80))

  const layout = await client.callTool({ name: 'check_diagram_layout', arguments: { diagramId: ids.at(-1) } })
  const layoutText = layout.content?.[0]?.text || ''
  check('check_diagram_layout', !layout.isError && layoutText.length > 0, layoutText.replace(/\n/g, ' ').slice(0, 80))
  const bad = await client.callTool({ name: 'check_diagram_layout', arguments: { diagramId: 'nope' } })
  check('check_diagram_layout rejects unknown id', bad.isError === true, (bad.content?.[0]?.text || '').slice(0, 60))
} finally {
  await client.close()
}

console.log(failures ? `\n${failures} failure(s)` : '\nMCP tools OK')
process.exit(failures ? 1 : 0)