import { readableSize } from '../sf/util.js'

const PART_BYTES = 400 * 1024 * 1024 // a browser tab cannot hold much more at once

/**
 * Collects files and makes ZIPs of them.
 * Large collections are split: a part is finished as soon as it is about 400 MB.
 */
export class ZipMaker {
  /** @param {(part: { name, data, type }) => void} onPart gets each finished ZIP */
  constructor(name, { onPart, compress = true, partBytes = PART_BYTES } = {}) {
    Object.assign(this, { name, onPart, compress, partBytes })
    this.part  = 0
    this.size  = 0
    this.zip   = null
    this.queue = Promise.resolve()
  }

  async add(path, data) {
    const step = this.queue.then(async () => {
      this.zip ??= new (await import('jszip')).default()
      this.zip.file(path, data)
      this.size += data.length ?? data.size ?? 0
      if (this.size >= this.partBytes) await this.finishPart(false)
    })
    this.queue = step.catch(() => {})
    return step
  }

  async finishPart(isLast) {
    const { zip } = this
    if (!zip) return
    this.zip  = null
    this.size = 0
    const data = await zip.generateAsync({
      type: typeof Blob !== 'undefined' && typeof window !== 'undefined' ? 'blob' : 'uint8array',
      ...(this.compress ? { compression: 'DEFLATE', compressionOptions: { level: 6 } } : { compression: 'STORE' }),
    })
    this.part++
    const several = this.part > 1 || !isLast
    this.onPart({ name: several ? `${this.name}_part${this.part}.zip` : `${this.name}.zip`, data, type: 'application/zip', note: readableSize(data.size ?? data.length) })
  }

  /** Make the last ZIP. */
  async finish() {
    await this.queue
    await this.finishPart(true)
  }
}
