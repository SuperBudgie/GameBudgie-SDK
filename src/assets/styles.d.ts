/** The SDK build turns each stylesheet and its local assets into a text module. */
declare module "*.css.js" {
  /** Document-scoped font declarations extracted at build time. */
  export const fontFaces: string;
  const stylesheet: string;
  export default stylesheet;
}
