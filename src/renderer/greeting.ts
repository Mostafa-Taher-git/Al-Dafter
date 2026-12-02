/** Interpolate the local profile name; never render a raw `{name}` token. (Bug C) */
export function renderGreeting(greeting: string, profileName: string): string {
  const name = (profileName ?? '').trim();
  const hasToken = /\{name\}/i.test(greeting);
  let output = greeting.replace(/\{name\}/gi, name);
  if (hasToken && !name) output = output.replace(/,\s*$/, '').replace(/\s+,/g, ',').trim();
  // No whitespace normalization here: this value is bound to the live greeting editor,
  // and trimming would swallow every space the user types. Saving trims instead.
  return output;
}
