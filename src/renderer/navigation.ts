type Navigation = { entries: Array<string | null>; index: number };
type NavigationAction =
  | { type: 'open'; id: string | null }
  | { type: 'step'; by: -1 | 1 }
  | { type: 'replace'; id: string; nextId: string }
  | { type: 'remove'; id: string };

export const HOME: Navigation = { entries: [null], index: 0 };

/** Keep history and its cursor together even when creation/deletion finishes in the background. */
export function navigate(state: Navigation, action: NavigationAction): Navigation {
  const { entries, index } = state;
  switch (action.type) {
    case 'open': {
      if (entries[index] === action.id) return state;
      const next = [...entries.slice(0, index + 1), action.id].slice(-40);
      return { entries: next, index: next.length - 1 };
    }
    case 'step': {
      const cursor = index + action.by;
      return cursor < 0 || cursor >= entries.length ? state : { entries, index: cursor };
    }
    case 'replace':
      return { entries: entries.map((id) => id === action.id ? action.nextId : id), index };
    case 'remove': {
      if (!entries.includes(action.id)) return state;
      const next: Navigation = { entries: [], index: 0 };
      entries.forEach((id, i) => {
        if (id === action.id && i !== index) return;
        const value = id === action.id ? null : id;
        if (next.entries.at(-1) !== value) next.entries.push(value);
        if (i === index) next.index = next.entries.length - 1;
      });
      return next;
    }
  }
}
