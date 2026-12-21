import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Face-derived authoring models live outside public/ so no build can copy them; only the dev server serves them.
const privateModels = (): Plugin => ({
  name: 'private-models-dev-only',
  apply: 'serve',
  configureServer(server) {
    const dir = path.resolve(__dirname, 'private-models')
    server.middlewares.use('/models/private', (req, res, next) => {
      const file = path.join(dir, path.basename(decodeURIComponent((req.url ?? '').split('?')[0])))
      if (!file.endsWith('.glb') || !fs.existsSync(file)) return next()
      res.setHeader('Content-Type', 'model/gltf-binary')
      fs.createReadStream(file).pipe(res)
    })
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), privateModels()],
  build: { chunkSizeWarningLimit: 1500 },
})
