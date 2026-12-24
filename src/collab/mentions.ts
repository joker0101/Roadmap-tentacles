/** Кого упомянули в тексте: «@Имя» или «@Имя Фамилия». Длинные имена проверяются первыми. */
export function mentionedIds(text: string, people: { id: string; name: string }[]): string[] {
  let rest = text.toLocaleLowerCase('ru');
  const found: string[] = [];
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    const tag = `@${p.name.toLocaleLowerCase('ru')}`;
    let at = rest.indexOf(tag), hit = false;
    while (at >= 0) {
      if (!/[\p{L}\p{N}_]/u.test(rest[at + tag.length] ?? '')) { hit = true; rest = `${rest.slice(0, at)}\u0000${rest.slice(at + tag.length)}`; at = rest.indexOf(tag, at + 1); } else at = rest.indexOf(tag, at + 1);
    }
    if (hit) found.push(p.id);
  }
  return found;
}
