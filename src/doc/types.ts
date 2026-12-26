export interface PMMark { type: string; attrs?: Record<string, any> }
export interface PMNode {
  type: string
  attrs?: Record<string, any>
  content?: PMNode[]
  marks?: PMMark[]
  text?: string
}
export const SCHEMA_VERSION = 1
export const emptyDoc = (): PMNode => ({ type: 'doc', content: [{ type: 'paragraph' }] })
