/**
 * Control characters, and the invisible and direction-changing ones that can disguise text
 * ("invoice\u202Egpj.exe" shows as "invoiceexe.jpg"). Dropped from names people didn't type
 * themselves: file names (feature 008) and AI client names (feature 013).
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we drop.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

export function stripInvisible(text: string): string {
  return text.replace(INVISIBLE, "");
}
