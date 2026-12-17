// iOS otherwise draws text-default symbols as emoji; font-variant-emoji does not fix it there.
const textEmoji = /\p{Emoji}/gu;
const emojiPresentation = /\p{Emoji_Presentation}/u;
const continuation = /^[\uFE0E\uFE0F\u200D\u{1F3FB}-\u{1F3FF}]/u;

export function textPresentation(text: string): string {
  return text.replace(textEmoji, (symbol: string, offset: number) => {
    if (symbol.codePointAt(0)! < 128 || emojiPresentation.test(symbol) || continuation.test(text.slice(offset + symbol.length)))
      return symbol;
    return `${symbol}\uFE0E`;
  });
}
