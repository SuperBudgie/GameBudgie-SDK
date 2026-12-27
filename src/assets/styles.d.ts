/** The SDK build turns each stylesheet and its local assets into a text module. */
declare module "*.css.js" {
  const stylesheet: string;
  export default stylesheet;
}
