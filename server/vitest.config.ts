import { defineConfig } from 'vitest/config'

// Only the sources' own tests: never a compiled copy left in build/.
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } })
