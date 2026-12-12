/** Keep the live range inclusive and insert late arrivals in timestamp order. */
export function updateHistory(records, incoming, field, from, to) {
  const next = records.filter((record) => {
    const time = Date.parse(record[field]);
    return time >= from && time <= to && record.id !== incoming?.id;
  });
  if (!incoming) return next;
  const time = Date.parse(incoming[field]);
  if (time >= from && time <= to) {
    const index = next.findIndex((record) => Date.parse(record[field]) > time);
    next.splice(index < 0 ? next.length : index, 0, incoming);
  }
  return next;
}
