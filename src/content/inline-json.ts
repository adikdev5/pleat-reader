// JSON objects that pages assign in their inline scripts, read without running the script.

/** The object from `start` to its closing brace, parsed; undefined if it doesn't close or isn't JSON. */
export function objectAt(source: string, start: number): unknown {
  const end = objectEnd(source, start);
  if (end === undefined) return undefined;
  try {
    return JSON.parse(source.slice(start, end));
  } catch {
    return undefined;
  }
}

/** Just past the `}` that closes the object starting at `start`. Braces inside strings don't count. */
function objectEnd(source: string, start: number): number | undefined {
  let depth = 0,
    inString = false,
    escaped = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (escaped) escaped = false;
    else if (inString) {
      if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return i + 1;
  }
  return undefined;
}
