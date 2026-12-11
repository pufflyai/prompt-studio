/**
 * Order positions for hand-arranged lists. A position can be created between any two
 * others, never needs rebalancing, and is unique to the device and counter that made it,
 * so two devices inserting at the same place get distinct, deterministically ordered keys.
 *
 * A key is `head + "!" + tag + counter + "1"`. The head orders keys; the suffix only makes
 * them unique. "!" sorts below every digit, so the suffix never changes how two different
 * heads compare. Heads start with a variable-length integer (as in fractional indexing):
 * appending increments it and prepending decrements it, so a list built by appending stays
 * at a few characters per key (logarithmic growth). Inserting between two keys uses the
 * midpoint of the whole keys, which grows only with repeated inserts at the same spot.
 */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SEP = "!";
/** Every character a key may hold, in code-point order ("!" < digits). */
const ALPH = SEP + DIGITS;
const BASE = ALPH.length;
const val = (c: string) => ALPH.indexOf(c);

/** A string strictly between a and b (b null = no upper bound), over ALPH. */
function mid(a: string, b: string | null) {
  let out = "";
  for (let i = 0; ; i++) {
    const da = i < a.length ? val(a[i]) : 0;
    const db = b !== null && i < b.length ? val(b[i]) : BASE;
    if (da === db) {
      out += ALPH[da];
      continue;
    }
    if (db - da > 1) return out + ALPH[(da + db) >> 1];
    out += ALPH[da];
    b = null;
  }
}

const fixed = (n: number, width: number) => {
  let s = "";
  for (let i = 0; i < width; i++) {
    s = DIGITS[n % DIGITS.length] + s;
    n = Math.floor(n / DIGITS.length);
  }
  return s;
};

const tagOf = (device: string) => {
  let h = 2166136261;
  for (let i = 0; i < device.length; i++) h = Math.imul(h ^ device.charCodeAt(i), 16777619) >>> 0;
  return fixed(h, 6);
};

// ---------------------------------------------------------------- variable-length integers
// "a0".."az" are 1-digit integers, "b00".. 2-digit, up to "z"; "Z" + 1 digit down to "A" for
// the negative side. Longer integers sort after (or, negative, before) shorter ones.

const intLength = (head: string) => {
  if (head >= "a" && head <= "z") return head.charCodeAt(0) - 97 + 2;
  if (head >= "A" && head <= "Z") return 90 - head.charCodeAt(0) + 2;
  return 0;
};

/** The integer part of a head, or null if the head does not start with a valid one. */
function intPart(head: string) {
  const n = intLength(head[0] ?? "");
  if (!n || head.length < n) return null;
  const s = head.slice(0, n);
  for (let i = 1; i < n; i++) if (!DIGITS.includes(s[i])) return null;
  return s;
}

function increment(x: string) {
  const [head, ...digs] = x;
  for (let i = digs.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) + 1;
    if (d < DIGITS.length) {
      digs[i] = DIGITS[d];
      return head + digs.join("");
    }
    digs[i] = "0";
  }
  if (head === "Z") return "a0";
  if (head === "z") return null;
  const h = String.fromCharCode(head.charCodeAt(0) + 1);
  if (h > "a") digs.push("0");
  else digs.pop();
  return h + digs.join("");
}

function decrement(x: string) {
  const [head, ...digs] = x;
  for (let i = digs.length - 1; i >= 0; i--) {
    const d = DIGITS.indexOf(digs[i]) - 1;
    if (d >= 0) {
      digs[i] = DIGITS[d];
      return head + digs.join("");
    }
    digs[i] = "z";
  }
  if (head === "a") return "Zz";
  if (head === "A") return null;
  const h = String.fromCharCode(head.charCodeAt(0) - 1);
  if (h < "Z") digs.push("z");
  else digs.pop();
  return h + digs.join("");
}

const headOf = (key: string) => {
  const i = key.lastIndexOf(SEP);
  return i > 0 ? key.slice(0, i) : null;
};

/** A position strictly between `a` and `b` (either may be null for the ends). */
export function between(a: string | null, b: string | null, device: string, counter: number) {
  if (a !== null && b !== null && a >= b) throw new Error(`between: ${a} >= ${b}`);
  const suffix = `${SEP}${tagOf(device)}${fixed(counter, 5)}1`;
  let head: string | null = null;
  if (a === null && b === null) head = "a0";
  else if (b === null) {
    // Append: the next integer after a's. Differs from a inside its integer part, so it
    // sorts after a whatever a's fraction and suffix are.
    const ia = intPart(headOf(a!) ?? "");
    head = ia && increment(ia);
  } else if (a === null) {
    const ib = intPart(headOf(b) ?? "");
    head = ib && decrement(ib);
  }
  // Between two keys (or an end we could not extend): midpoint of the whole keys.
  return (head ?? mid(a ?? "", b)) + suffix;
}
