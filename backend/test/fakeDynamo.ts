/**
 * In-memory DynamoDB for tests. Implements the DocumentClient commands the backend uses
 * (Get, Put, Update, Query, BatchGet, TransactWrite) and evaluates real condition, update
 * and key expressions, including ConditionalCheckFailed and TransactionCanceled errors.
 */
type Item = Record<string, any>;
type Vals = Record<string, any>;
type Names = Record<string, string>;

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));
const err = (name: string, message = name) => Object.assign(new Error(message), { name });

/* ------------------------------------------------ tokenizer */
type Tok = { t: string; v: string };
function lex(s: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(<>|<=|>=|=|<|>|\(|\)|,|\+|-|\.|\[|\]|:[A-Za-z0-9_]+|#[A-Za-z0-9_]+|[A-Za-z_][A-Za-z0-9_]*|\d+)/y;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while (re.lastIndex < s.length) {
    if (/^\s*$/.test(s.slice(re.lastIndex))) break;
    m = re.exec(s);
    if (!m) throw err('ValidationException', `Cannot parse expression near: ${s.slice(re.lastIndex)}`);
    const v = m[1];
    const t = v.startsWith(':') ? 'val' : v.startsWith('#') ? 'name' : /^[A-Za-z_]/.test(v) ? 'id' : /^\d+$/.test(v) ? 'num' : v;
    out.push({ t, v });
  }
  return out;
}

class P {
  i = 0;
  toks: Tok[]; names: Names; vals: Vals;
  constructor(expr: string, names: Names = {}, vals: Vals = {}) { this.toks = lex(expr); this.names = names; this.vals = vals; }
  peek(v?: string) { const k = this.toks[this.i]; return v === undefined ? k : k && (k.v.toUpperCase() === v.toUpperCase()) ? k : undefined; }
  take(v?: string) {
    const k = this.toks[this.i];
    if (!k || (v && k.v.toUpperCase() !== v.toUpperCase())) throw err('ValidationException', `Expected ${v ?? 'token'} got ${k?.v}`);
    this.i++; return k;
  }
  done() { return this.i >= this.toks.length; }
  /** Attribute path as list of segments. */
  path(): (string | number)[] {
    const segs: (string | number)[] = [];
    const seg = () => {
      const k = this.take();
      if (k.t === 'name') { if (!(k.v in this.names)) throw err('ValidationException', `Missing name ${k.v}`); return this.names[k.v]; }
      if (k.t === 'id') return k.v;
      throw err('ValidationException', `Bad path ${k.v}`);
    };
    segs.push(seg());
    for (;;) {
      if (this.peek('.')) { this.take('.'); segs.push(seg()); }
      else if (this.peek('[')) { this.take('['); segs.push(Number(this.take().v)); this.take(']'); }
      else break;
    }
    return segs;
  }
  value(k: Tok) { if (!(k.v in this.vals)) throw err('ValidationException', `Missing value ${k.v}`); return this.vals[k.v]; }
}

const getPath = (item: Item | undefined, path: (string | number)[]) => path.reduce<any>((o, s) => (o == null ? undefined : o[s]), item);
function setPath(item: Item, path: (string | number)[], v: any) {
  let o: any = item;
  for (const s of path.slice(0, -1)) { if (o[s] == null) throw err('ValidationException', 'The document path provided in the update expression is invalid for update'); o = o[s]; }
  o[path[path.length - 1]] = v;
}
function delPath(item: Item, path: (string | number)[]) {
  const parent = getPath(item, path.slice(0, -1));
  if (parent != null) delete parent[path[path.length - 1]];
}
const eq = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);

/* ------------------------------------------------ conditions */
function operand(p: P, item: Item | undefined): any {
  const k = p.peek()!;
  if (k.t === 'val') { p.take(); return p.value(k); }
  if (k.v.toLowerCase() === 'size' && p.toks[p.i + 1]?.v === '(') {
    p.take(); p.take('('); const v = getPath(item, p.path()); p.take(')');
    return v == null ? undefined : typeof v === 'string' || Array.isArray(v) ? v.length : Object.keys(v).length;
  }
  return getPath(item, p.path());
}
function primary(p: P, item: Item | undefined): boolean {
  if (p.peek('(')) { p.take('('); const v = orExpr(p, item); p.take(')'); return v; }
  if (p.peek('NOT')) { p.take(); return !primary(p, item); }
  const k = p.peek()!;
  const fn = k.v.toLowerCase();
  if (['attribute_exists', 'attribute_not_exists', 'begins_with', 'contains'].includes(fn) && p.toks[p.i + 1]?.v === '(') {
    p.take(); p.take('(');
    const path = p.path();
    let arg: any;
    if (p.peek(',')) { p.take(','); arg = operand(p, item); }
    p.take(')');
    const v = getPath(item, path);
    if (fn === 'attribute_exists') return v !== undefined;
    if (fn === 'attribute_not_exists') return v === undefined;
    if (fn === 'begins_with') return typeof v === 'string' && v.startsWith(arg);
    return Array.isArray(v) ? v.some(x => eq(x, arg)) : typeof v === 'string' && v.includes(arg);
  }
  const left = operand(p, item);
  if (p.peek('BETWEEN')) { p.take(); const lo = operand(p, item); p.take('AND'); const hi = operand(p, item); return left !== undefined && cmp(left, lo) >= 0 && cmp(left, hi) <= 0; }
  if (p.peek('IN')) {
    p.take(); p.take('('); const opts = [operand(p, item)];
    while (p.peek(',')) { p.take(','); opts.push(operand(p, item)); }
    p.take(')'); return opts.some(o => eq(o, left));
  }
  const op = p.take().v;
  const right = operand(p, item);
  if (op === '=') return left !== undefined && eq(left, right);
  if (op === '<>') return !eq(left, right);
  if (left === undefined || right === undefined || typeof left !== typeof right) return false;
  return { '<': cmp(left, right) < 0, '<=': cmp(left, right) <= 0, '>': cmp(left, right) > 0, '>=': cmp(left, right) >= 0 }[op] ?? (() => { throw err('ValidationException', `Bad operator ${op}`); })();
}
function andExpr(p: P, item: Item | undefined): boolean {
  let v = primary(p, item);
  while (p.peek('AND')) { p.take(); const r = primary(p, item); v = v && r; }
  return v;
}
function orExpr(p: P, item: Item | undefined): boolean {
  let v = andExpr(p, item);
  while (p.peek('OR')) { p.take(); const r = andExpr(p, item); v = v || r; }
  return v;
}
export function evalCondition(expr: string | undefined, item: Item | undefined, names?: Names, vals?: Vals) {
  if (!expr) return true;
  const p = new P(expr, names, vals);
  const v = orExpr(p, item);
  if (!p.done()) throw err('ValidationException', `Trailing tokens in ${expr}`);
  return v;
}

/* ------------------------------------------------ updates */
function updValue(p: P, item: Item): any {
  const k = p.peek()!;
  const fn = k.v.toLowerCase();
  let v: any;
  if (fn === 'if_not_exists' && p.toks[p.i + 1]?.v === '(') {
    p.take(); p.take('('); const cur = getPath(item, p.path()); p.take(','); const alt = updValue(p, item); p.take(')');
    v = cur === undefined ? alt : cur;
  } else if (fn === 'list_append' && p.toks[p.i + 1]?.v === '(') {
    p.take(); p.take('('); const a = updValue(p, item); p.take(','); const b = updValue(p, item); p.take(')');
    if (!Array.isArray(a) || !Array.isArray(b)) throw err('ValidationException', 'list_append needs lists');
    v = [...a, ...b];
  } else if (k.t === 'val') { p.take(); v = clone(p.value(k)); }
  else { v = clone(getPath(item, p.path())); if (v === undefined) throw err('ValidationException', 'The provided expression refers to an attribute that does not exist in the item'); }
  if (p.peek('+') || p.peek('-')) {
    const op = p.take().v; const r = updValue(p, item);
    if (typeof v !== 'number' || typeof r !== 'number') throw err('ValidationException', 'Arithmetic on non-number');
    v = op === '+' ? v + r : v - r;
  }
  return v;
}
export function applyUpdate(expr: string, item: Item, names?: Names, vals?: Vals) {
  const p = new P(expr, names, vals);
  const before = clone(item);
  while (!p.done()) {
    const clause = p.take().v.toUpperCase();
    const more = () => p.peek(',') ? (p.take(','), true) : false;
    if (clause === 'SET') {
      do { const path = p.path(); p.take('='); setPath(item, path, updValue(p, before)); } while (more());
    } else if (clause === 'ADD') {
      do {
        const path = p.path(); const v = p.value(p.take());
        const cur = getPath(item, path);
        if (typeof v !== 'number') throw err('ValidationException', 'ADD supports numbers only in this fake');
        if (cur !== undefined && typeof cur !== 'number') throw err('ValidationException', 'ADD on non-number');
        setPath(item, path, (cur ?? 0) + v);
      } while (more());
    } else if (clause === 'REMOVE') {
      do { delPath(item, p.path()); } while (more());
    } else throw err('ValidationException', `Unsupported clause ${clause}`);
  }
}

/* ------------------------------------------------ table */
export class FakeDynamo {
  items = new Map<string, Item>();
  calls: string[] = [];
  /** Optional hook to interleave writes and simulate races. */
  beforeWrite?: (op: string, input: any) => Promise<void> | void;

  /** Real DynamoDB rejects placeholders that no expression uses; so does the fake. */
  private validate(input: any) {
    const text = [input.UpdateExpression, input.ConditionExpression, input.KeyConditionExpression, input.FilterExpression].filter(Boolean).join(' ');
    for (const k of Object.keys(input.ExpressionAttributeValues ?? {})) if (!new RegExp(`${k}(?![A-Za-z0-9_])`).test(text)) throw err('ValidationException', `Value provided in ExpressionAttributeValues unused in expressions: keys: {${k}}`);
    for (const k of Object.keys(input.ExpressionAttributeNames ?? {})) if (!new RegExp(`${k}(?![A-Za-z0-9_])`).test(text)) throw err('ValidationException', `Value provided in ExpressionAttributeNames unused in expressions: keys: {${k}}`);
  }
  private check(cond: string | undefined, key: string, names?: Names, vals?: Vals) {
    if (!evalCondition(cond, this.items.get(key), names, vals)) throw err('ConditionalCheckFailedException', 'The conditional request failed');
  }
  private doUpdate(input: any) {
    this.validate(input);
    const key = input.Key.pk;
    this.check(input.ConditionExpression, key, input.ExpressionAttributeNames, input.ExpressionAttributeValues);
    const item = clone(this.items.get(key)) ?? { pk: key };
    applyUpdate(input.UpdateExpression, item, input.ExpressionAttributeNames, input.ExpressionAttributeValues);
    for (const [k, v] of Object.entries(item)) if (v === undefined) delete item[k];
    this.items.set(key, item);
    return item;
  }

  async send(command: any): Promise<any> {
    const name = command.constructor.name as string;
    const input = command.input;
    this.calls.push(name);
    switch (name) {
      case 'GetCommand': return { Item: clone(this.items.get(input.Key.pk)) };
      case 'PutCommand': {
        await this.beforeWrite?.('Put', input);
        this.validate(input);
        this.check(input.ConditionExpression, input.Item.pk, input.ExpressionAttributeNames, input.ExpressionAttributeValues);
        this.items.set(input.Item.pk, stripUndefined(clone(input.Item)));
        return {};
      }
      case 'UpdateCommand': {
        await this.beforeWrite?.('Update', input);
        return { Attributes: clone(this.doUpdate(input)) };
      }
      case 'BatchGetCommand': {
        const [table, req] = Object.entries(input.RequestItems)[0] as [string, any];
        if (req.Keys.length > 100) throw err('ValidationException', 'Too many keys');
        return { Responses: { [table]: req.Keys.map((k: Item) => clone(this.items.get(k.pk))).filter(Boolean) }, UnprocessedKeys: {} };
      }
      case 'TransactWriteCommand': {
        await this.beforeWrite?.('Transact', input);
        const ops = input.TransactItems as any[];
        if (ops.length > 100) throw err('ValidationException', 'Too many transaction items');
        const keys = ops.map(o => (o.Put?.Item ?? o.Update?.Key ?? o.ConditionCheck?.Key ?? o.Delete?.Key).pk);
        if (new Set(keys).size !== keys.length) throw err('ValidationException', 'Transaction request cannot include multiple operations on one item');
        const snapshot = new Map(this.items);
        try {
          for (const o of ops) {
            if (o.Put) { this.validate(o.Put); this.check(o.Put.ConditionExpression, o.Put.Item.pk, o.Put.ExpressionAttributeNames, o.Put.ExpressionAttributeValues); this.items.set(o.Put.Item.pk, stripUndefined(clone(o.Put.Item))); }
            else if (o.Update) this.doUpdate(o.Update);
            else if (o.ConditionCheck) this.check(o.ConditionCheck.ConditionExpression, o.ConditionCheck.Key.pk, o.ConditionCheck.ExpressionAttributeNames, o.ConditionCheck.ExpressionAttributeValues);
            else if (o.Delete) { this.check(o.Delete.ConditionExpression, o.Delete.Key.pk); this.items.delete(o.Delete.Key.pk); }
          }
        } catch (e: any) {
          this.items = snapshot;
          if (e.name === 'ConditionalCheckFailedException') throw err('TransactionCanceledException', 'Transaction cancelled, please refer cancellation reasons for specific reasons [ConditionalCheckFailed]');
          throw e;
        }
        return {};
      }
      case 'QueryCommand': {
        this.validate(input);
        const index = input.IndexName as string;
        const pkAttr = `${index}pk`, skAttr = `${index}sk`;
        const keyExpr: string = input.KeyConditionExpression;
        const vals = input.ExpressionAttributeValues ?? {};
        const m = keyExpr.match(new RegExp(`^${pkAttr} = (:\\w+)(?: AND begins_with\\(${skAttr}, (:\\w+)\\))?$`));
        if (!m) throw err('ValidationException', `Unsupported key condition ${keyExpr}`);
        let rows = [...this.items.values()].filter(it => it[pkAttr] === vals[m[1]] && it[skAttr] !== undefined
          && (!m[2] || String(it[skAttr]).startsWith(vals[m[2]])));
        rows.sort((a, b) => cmp(a[skAttr], b[skAttr]) || cmp(a.pk, b.pk));
        if (input.ScanIndexForward === false) rows.reverse();
        if (input.ExclusiveStartKey) {
          const at = rows.findIndex(r => r.pk === input.ExclusiveStartKey.pk);
          rows = at >= 0 ? rows.slice(at + 1) : rows;
        }
        const limit = input.Limit ?? rows.length;
        const page = rows.slice(0, limit);
        const last = rows.length > limit ? page[page.length - 1] : undefined;
        const LastEvaluatedKey = last && { pk: last.pk, [pkAttr]: last[pkAttr], [skAttr]: last[skAttr] };
        if (input.Select === 'COUNT') return { Count: page.length, LastEvaluatedKey };
        return { Items: page.map(clone), Count: page.length, LastEvaluatedKey };
      }
      default: throw err('ValidationException', `FakeDynamo does not support ${name}`);
    }
  }
}

function stripUndefined(item: Item) {
  for (const [k, v] of Object.entries(item)) if (v === undefined) delete item[k];
  return item;
}
