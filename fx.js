const VUV = "VUV";
const CURRENCIES = {
  FJD: "Fiji dollar",
  AUD: "Australian dollar",
  NZD: "New Zealand dollar",
  SBD: "Solomon Islands dollar",
  XPF: "Pacific franc",
  PGK: "Papua New Guinea kina",
  USD: "US dollar",
  EUR: "Euro",
  SGD: "Singapore dollar",
  CNY: "Chinese yuan",
  JPY: "Japanese yen",
  GBP: "British pound",
  WST: "Samoan tala",
  TOP: "Tongan paanga"
};
const RATE_ONE = 1e4;
const toVatu = (minor, rate) => Math.round(minor * rate / 1e6);
function receiptsToVatu(minors, rate) {
  let running = 0;
  return minors.map((m) => {
    const before = toVatu(running, rate);
    running += m;
    return toVatu(running, rate) - before;
  });
}
function typedDecimal(s, places) {
  const [whole, ...rest] = s.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
  const head = whole.replace(/^0+(?=\d)/, "").slice(0, 9);
  return rest.length ? `${head || "0"}.${rest.join("").slice(0, places)}` : head;
}
const scaled = (s, places) => {
  const [whole, frac = ""] = typedDecimal(s, places).split(".");
  return Number(whole || 0) * 10 ** places + Number(frac.padEnd(places, "0") || 0);
};
const parseMinor = (s) => scaled(s, 2);
const parseRate = (s) => scaled(s, 4);
const minorText = (minor) => (minor / 100).toFixed(2);
const rateText = (rate) => (rate / RATE_ONE).toFixed(4).replace(/(\.\d{2}\d*?)0+$/, "$1");
const foreign = (code, minor) => `${minor < 0 ? "-" : ""}${code} ${minorText(Math.abs(minor)).replace(/\B(?=(\d{3})+\.)/g, ",")}`;
const looksWrong = (typed, daily) => typed > 0 && daily > 0 && Math.abs(typed / daily - 1) > 0.15;
export {
  CURRENCIES,
  RATE_ONE,
  VUV,
  foreign,
  looksWrong,
  minorText,
  parseMinor,
  parseRate,
  rateText,
  receiptsToVatu,
  toVatu,
  typedDecimal
};
