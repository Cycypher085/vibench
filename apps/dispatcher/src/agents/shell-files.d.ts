/** Bun puts the text of the script into the bundle: `import text from './x.sh' with { type: 'text' }`. */
declare module '*.sh' {
  const text: string;
  export default text;
}
