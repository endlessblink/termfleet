// Equivalent retries are identical even if the transport reorders object keys.
export function encode(value) {
  if (Array.isArray(value)) return `[${value.map(item => encode(item) ?? 'null').join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${encode(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}
