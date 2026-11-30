/** Interpolate the local profile name; never render a raw `{name}` token. (Bug C) */
export function renderGreeting(greeting: string, profileName: string): string {
  const name = (profileName ?? '').trim();
  const hasToken = /\{name\}/i.test(greeting);
  let output = greeting.replace(/\{name\}/gi, name);
  if (hasToken && !name) output = output.replace(/,\s*$/, '').replace(/\s+,/g, ',').trim();
  return output.replace(/\s{2,}/g, ' ').trim();
}
