import { PodcastCategoryDto } from '../../services/podcastApi';

export interface OrderedPodcastCategory {
  category: PodcastCategoryDto;
  depth: number;
  pathLabel: string;
}

/**
 * Returns ordered categories in depth-first tree order with cycle protection.
 */
export function buildOrderedPodcastCategoryList(categories: PodcastCategoryDto[]): OrderedPodcastCategory[] {
  const byId = new Map<string, PodcastCategoryDto>();
  const childrenMap = new Map<string, PodcastCategoryDto[]>();
  categories.forEach((c) => byId.set(c.id, c));

  const roots: PodcastCategoryDto[] = [];
  for (const cat of categories) {
    const pid = cat.parentId && byId.has(cat.parentId) && cat.parentId !== cat.id ? cat.parentId : null;
    if (!pid) {
      roots.push(cat);
    } else {
      const list = childrenMap.get(pid) || [];
      list.push(cat);
      childrenMap.set(pid, list);
    }
  }

  const sortCats = (a: PodcastCategoryDto, b: PodcastCategoryDto) =>
    (a.sortOrder || 0) - (b.sortOrder || 0) || a.name.localeCompare(b.name, 'fa');

  roots.sort(sortCats);
  for (const list of childrenMap.values()) list.sort(sortCats);

  const result: OrderedPodcastCategory[] = [];
  const visited = new Set<string>();

  const walk = (node: PodcastCategoryDto, depth: number, trail: string[]) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    const nextTrail = [...trail, node.name];
    result.push({
      category: node,
      depth,
      pathLabel: nextTrail.join(' › '),
    });
    const kids = childrenMap.get(node.id) || [];
    for (const child of kids) walk(child, depth + 1, nextTrail);
  };

  for (const root of roots) walk(root, 0, []);
  for (const cat of categories) {
    if (!visited.has(cat.id)) walk(cat, 0, []);
  }
  return result;
}

/**
 * Collects all descendant category IDs under a given parent category ID.
 */
export function getDescendantPodcastCategoryIds(
  rootId: string,
  categories: PodcastCategoryDto[]
): string[] {
  const childrenMap = new Map<string, string[]>();
  for (const c of categories) {
    if (c.parentId && c.parentId !== c.id) {
      const list = childrenMap.get(c.parentId) || [];
      list.push(c.id);
      childrenMap.set(c.parentId, list);
    }
  }
  const out: string[] = [];
  const stack = [...(childrenMap.get(rootId) || [])];
  const seen = new Set<string>([rootId]);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    for (const childId of childrenMap.get(id) || []) stack.push(childId);
  }
  return out;
}

export function formatPodcastCategoryOptionLabel(name: string, depth: number): string {
  if (depth <= 0) return name;
  return `${'— '.repeat(Math.min(depth, 3))}↳ ${name}`;
}

export function getPodcastCategoryBreadcrumb(
  categoryId: string | null | undefined,
  categories: PodcastCategoryDto[]
): string {
  if (!categoryId) return '';
  const map = new Map<string, PodcastCategoryDto>();
  categories.forEach((c) => map.set(c.id, c));
  const parts: string[] = [];
  const seen = new Set<string>();
  let curr = map.get(categoryId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    parts.unshift(curr.name);
    curr = curr.parentId ? map.get(curr.parentId) : undefined;
  }
  return parts.join(' › ');
}
