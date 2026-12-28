// The browser receives only the index already filtered for the current session.
export function searchTopics(index, query) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return index.filter(({ title, group, panel, terms }) => {
    const text = [title, group, panel, terms].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}
