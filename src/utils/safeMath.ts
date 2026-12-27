/**
 * Safe recursive-descent arithmetic evaluator (no eval / Function constructor).
 * Supports +, -, *, /, %, ^, parentheses, and unary +/-.
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '%' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = '';
      let dots = 0;
      while (i < expr.length && (/\d/.test(expr[i]) || expr[i] === '.')) {
        if (expr[i] === '.') dots++;
        if (dots > 1) throw new Error('Invalid number format');
        numStr += expr[i];
        i++;
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error('Number out of range');
      tokens.push({ type: 'number', value });
      continue;
    }
    throw new Error(`Unsupported character "${ch}"`);
  }

  return tokens;
}

export function evaluateSafeMath(expression: string): number {
  const cleaned = expression.trim().slice(0, 200);
  if (!cleaned) throw new Error('Expression is empty');

  const tokens = tokenize(cleaned);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { type: 'op'; value: '+' | '-' }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value.match(/^[*\/%]$/)) {
      const op = (consume() as { type: 'op'; value: '*' | '/' | '%' }).value;
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero');
      }
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return left;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
      consume();
      const exponent = parsePower();
      const result = Math.pow(base, exponent);
      if (!Number.isFinite(result)) throw new Error('Result out of range');
      return result;
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op') {
      const op = (peek() as { type: 'op'; value: string }).value;
      if (op === '+' || op === '-') {
        consume();
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const token = peek();
    if (!token) throw new Error('Unexpected end of expression');
    if (token.type === 'number') {
      consume();
      return token.value;
    }
    if (token.type === 'lparen') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis');
      }
      consume();
      return val;
    }
    throw new Error('Unexpected token in expression');
  }

  const result = parseExpression();
  if (pos !== tokens.length) {
    throw new Error('Unexpected trailing tokens');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not finite');
  }
  return result;
}
