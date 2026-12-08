const priorityRank = { High: 0, Medium: 1, Low: 2 };
const compareDates = (a, b) => (a || '\uffff').localeCompare(b || '\uffff');

export function sequenceTasks(tasks, roadmapOrder = []) {
  const positions = new Map(roadmapOrder.map((id, index) => [id, index]));
  return [...tasks].sort((a, b) =>
    (positions.get(a.id) ?? positions.size) - (positions.get(b.id) ?? positions.size) ||
    compareDates(a.startDate, b.startDate) || compareDates(a.deadline, b.deadline) ||
    priorityRank[a.priority] - priorityRank[b.priority]);
}
