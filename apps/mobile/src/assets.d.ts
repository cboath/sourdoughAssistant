// Bundled raster images (the placeholder glyph). Metro resolves these to an image source.
declare module '*.png' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
