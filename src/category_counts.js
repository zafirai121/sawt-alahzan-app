// The search tab's categories: how many tracks each has, and the first of them
// (its card's picture), in one pass over the library. One pass per category
// (15,000 tracks, a dozen categories) held the tab for every visit
export function categoryCounts(tracks, categories) {
  const byValue = new Map(); // a track's category value → the categories listing it
  for (const cat of categories) {
    for (const v of new Set(cat.values)) {
      if (!byValue.has(v)) byValue.set(v, []);
      byValue.get(v).push(cat);
    }
  }
  const counts = new Map(categories.map((c) => [c, { count: 0, first: null }]));
  for (const t of tracks) {
    const cats = byValue.get(t.category);
    if (!cats) continue;
    for (const cat of cats) {
      const c = counts.get(cat);
      if (!c.first) c.first = t;
      c.count++;
    }
  }
  return counts;
}
