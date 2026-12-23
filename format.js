const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const group = (n) => String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, ",");
const vt = (n) => `${n < 0 ? "-" : ""}VT ${group(n)}`;
const parseVt = (s) => Number(s.replace(/\D/g, "").slice(0, 10) || 0);
const typedVt = (s) => s.replace(/\D/g, "") ? group(parseVt(s)) : "";
const toDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => toDay(/* @__PURE__ */ new Date());
const fromDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const showDay = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const addDays = (s, n) => {
  const d = fromDay(s);
  d.setDate(d.getDate() + n);
  return toDay(d);
};
const daysBetween = (a, b) => Math.round((fromDay(b).getTime() - fromDay(a).getTime()) / 864e5);
export {
  addDays,
  daysBetween,
  fromDay,
  group,
  parseVt,
  showDay,
  toDay,
  today,
  typedVt,
  vt
};
