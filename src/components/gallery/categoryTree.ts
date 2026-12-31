import { VideoCategoryItem } from '../../types';

export interface OrderedCategoryNode {
  category: VideoCategoryItem;
  depth: number;
  parentName: string | null;
}

/**
 * Flatten categories into parent -> indented child order while guarding against cycles.
 */
export function buildOrderedCategoryList(categories: VideoCategoryItem[]): OrderedCategoryNode[] {
  const map = new Map<string, VideoCategoryItem>();
  for (const c of categories) {
    map.set(c.id, c);
  }

  const childrenMap = new Map<string, VideoCategoryItem[]>();
  const roots: VideoCategoryItem[] = [];

  for (const c of categories) {
    const pid = c.parentId && map.has(c.parentId) && c.parentId !== c.id ? c.parentId : null;
    if (pid) {
      const list = childrenMap.get(pid) || [];
      list.push(c);
      childrenMap.set(pid, list);
    } else {
      roots.push(c);
    }
  }

  const out: OrderedCategoryNode[] = [];
  const visited = new Set<string>();

  const walk = (cat: VideoCategoryItem, depth: number, parentName: string | null) => {
    if (visited.has(cat.id)) return;
    visited.add(cat.id);
    out.push({ category: cat, depth, parentName });
    const children = childrenMap.get(cat.id) || [];
    for (const child of children) {
      walk(child, depth + 1, cat.name);
    }
  };

  for (const root of roots) {
    walk(root, 0, null);
  }

  // Fallback for any disconnected cycle nodes
  for (const c of categories) {
    if (!visited.has(c.id)) {
      walk(c, 0, null);
    }
  }

  return out;
}

export function formatIndentedCategoryLabel(name: string, depth: number): string {
  if (depth <= 0) return name;
  return `${'  '.repeat(Math.min(depth, 4))}↳ ${name}`;
}

export function getDescendantIdSet(rootId: string, categories: VideoCategoryItem[]): Set<string> {
  const result = new Set<string>([rootId]);
  const childrenByParent = new Map<string, string[]>();
  for (const c of categories) {
    if (c.parentId) {
      const list = childrenByParent.get(c.parentId) || [];
      list.push(c.id);
      childrenByParent.set(c.parentId, list);
    }
  }
  const queue = [rootId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const children = childrenByParent.get(cur) || [];
    for (const childId of children) {
      if (!result.has(childId)) {
        result.add(childId);
        queue.push(childId);
      }
    }
  }
  return result;
}
