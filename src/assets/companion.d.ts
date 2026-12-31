/** Blender mesh bytes embedded by the companion build. */
declare module "*.gz" {
  const data: Uint8Array<ArrayBuffer>;
  export default data;
}
declare module "*.webp" {
  const url: string;
  export default url;
}
declare module "*.glsl" {
  const shader: string;
  export default shader;
}
