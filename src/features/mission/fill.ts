export const BLANK = "___";

export function splitTemplate(template: string) {
  return template.split(BLANK);
}

export function fillTemplate(
  template: string,
  bank: string[],
  fill: (number | null)[],
) {
  return splitTemplate(template).reduce(
    (query, segment, blank) =>
      blank === 0
        ? segment
        : `${query}${bank[fill[blank - 1] ?? -1] ?? BLANK}${segment}`,
    "",
  );
}

export function exampleQuery(bagian: { kode: string }[]) {
  return bagian.map((part) => part.kode).join(" ");
}
