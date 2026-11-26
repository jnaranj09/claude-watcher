// The generated terminal page (`npm run build:terminal`) is an asset: Metro gives its module id.
declare module '*.html' {
  const asset: number
  export default asset
}

// PNG art is an asset too: Metro gives its module id (it picks the @2x and @3x files by density).
declare module '*.png' {
  const asset: number
  export default asset
}
