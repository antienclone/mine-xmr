// randomx.js giải mã WASM bằng Buffer.from(str, 'base64') — chỉ có trong Node.
// Shim tối thiểu cho trình duyệt / Web Worker.
if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = {
    from(str) {
      const bin = atob(str)
      const out = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
      return out
    },
  }
}
