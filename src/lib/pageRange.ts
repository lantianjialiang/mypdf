export function parsePageRange(input: string, pageCount: number): number[] {
  const selected = new Set<number>();
  for (const item of input.trim().replaceAll('，', ',').split(',')) {
    const match = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(item.trim());
    if (!match) throw new Error('请输入有效的页码范围，例如 1-3,5。');
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > pageCount) throw new Error('页码范围超出文档页数或起止顺序有误。');
    for (let page = start; page <= end; page++) selected.add(page - 1);
  }
  return [...selected].sort((a, b) => a - b);
}
