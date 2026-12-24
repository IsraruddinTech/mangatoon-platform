// Ambient module declarations for CSS and static asset imports in Vite client builds.
// Avoids `/// <reference types="vite/client" />` in root tsconfig so Vercel's Node.js
// serverless compiler (`@vercel/node`) never fails with TS2688 when resolving vite/client.
declare module '*.css' {}
declare module '*.svg' {
  const src: string;
  export default src;
}
declare module '*.png' {
  const src: string;
  export default src;
}
declare module '*.jpg' {
  const src: string;
  export default src;
}
declare module '*.jpeg' {
  const src: string;
  export default src;
}
declare module '*.webp' {
  const src: string;
  export default src;
}
