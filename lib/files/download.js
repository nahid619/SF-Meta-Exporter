/** Start a download in the browser. Returns the address, so the button can offer it again. */
export function makeUrl({ data, type }) {
  return URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }))
}

export function download(url, name) {
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function saveFile(file) {
  const url = makeUrl(file)
  download(url, file.name)
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
