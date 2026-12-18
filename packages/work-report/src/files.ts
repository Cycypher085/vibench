/** A file name from the public title: what a file system refuses dropped. */
export function fileBase(title: string) {
  const base = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return base || '工作报告';
}
