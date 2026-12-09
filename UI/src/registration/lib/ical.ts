export const escapeIcs = (s: string) => s.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, c => '\\' + c);
export function fold(line: string) {
  const encoder = new TextEncoder();
  let output = '', length = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (length + bytes > 75) { output += '\r\n '; length = 1; }
    output += char;
    length += bytes;
  }
  return output;
}
