// Parsers for MCP tool arguments, which arrive as untyped JSON.

export function objectArg(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return {};
  }
  return args as Record<string, unknown>;
}

export function optionalString(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? value : undefined;
}

export function requiredString(
  args: Record<string, unknown>,
  key: string,
): string {
  const value = optionalString(args, key);
  if (!value) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

// Unlike requiredString, allows the empty string (e.g. clearing a frame).
export function requiredText(
  args: Record<string, unknown>,
  key: string,
): string {
  const value = optionalString(args, key);
  if (value === undefined) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

export function requiredTrimmedString(
  args: Record<string, unknown>,
  key: string,
): string {
  const value = requiredString(args, key).trim();
  if (!value) {
    throw new Error(`Missing required string argument: ${key}`);
  }
  return value;
}

export function optionalBoolean(
  args: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const value = args[key];
  return typeof value === 'boolean' ? value : undefined;
}

export function optionalStringArray(
  args: Record<string, unknown>,
  key: string,
): string[] | undefined {
  if (!(key in args)) {
    return undefined;
  }
  const value = args[key];
  if (!Array.isArray(value)) {
    throw new Error(`Expected string array argument: ${key}`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new Error(`Expected string array argument: ${key}`);
    }
    return item;
  });
}

export interface TextEdit {
  oldText: string;
  newText: string;
}

export function textEditsArg(
  args: Record<string, unknown>,
  key = 'edits',
): TextEdit[] {
  const value = args[key];
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`Expected a non-empty ${key} array`);
  }
  return value.map((item, index) => {
    const { oldText, newText } = objectArg(item);
    if (typeof oldText !== 'string' || oldText === '') {
      throw new Error(`${key}[${index}].oldText must be a non-empty string`);
    }
    if (typeof newText !== 'string') {
      throw new Error(`${key}[${index}].newText must be a string`);
    }
    return { oldText, newText };
  });
}

export function optionalNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

export function requiredNumber(
  args: Record<string, unknown>,
  key: string,
): number {
  const value = optionalNumber(args, key);
  if (value === undefined) {
    throw new Error(`Missing required number argument: ${key}`);
  }
  return value;
}

export function optionalPositiveNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = optionalNumber(args, key);
  if (value !== undefined && value <= 0) {
    throw new Error(`${key} must be greater than zero.`);
  }
  return value;
}
