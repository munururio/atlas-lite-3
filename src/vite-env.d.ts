/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** link geral do curso (opcional, ver src/config.ts) */
  readonly VITE_COURSE_HOME_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
