// Icons as SVG markup, imported with `?raw` (see unplugin-icons): for the
// canvas, which draws them itself.
declare module "~icons/*?raw" {
  const svg: string;
  export default svg;
}
