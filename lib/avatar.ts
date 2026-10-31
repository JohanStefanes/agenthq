// Agent Mail names are "AdjectiveNoun" (HazyHare, TopazSparrow), so the noun picks the character.
const BY_WORD: Record<string, string> = {
  hare: "🐇", rabbit: "🐇", sparrow: "🐦", bird: "🐦", condor: "🦅", eagle: "🦅", hawk: "🦅", owl: "🦉",
  fox: "🦊", wolf: "🐺", bear: "🐻", panda: "🐼", koala: "🐨", tiger: "🐯", lion: "🦁", cat: "🐱",
  dog: "🐶", frog: "🐸", otter: "🦦", beaver: "🦫", badger: "🦡", deer: "🦌", moose: "🫎", whale: "🐋",
  dolphin: "🐬", shark: "🦈", fish: "🐟", octopus: "🐙", turtle: "🐢", snake: "🐍", dragon: "🐉",
  castle: "🏰", lake: "🌊", river: "🌊", mountain: "⛰️", stone: "🪨", tree: "🌳", forest: "🌲",
};
const FALLBACK = ["🤖", "👾", "🦄", "🐧", "🦝", "🐹", "🦔", "🐞"];

// Same name, same character on every visit: a known noun, else a hash of the name.
export function avatar(name: string): string {
  const noun = name.match(/[A-Z][a-z]+$/)?.[0].toLowerCase() ?? "";
  if (BY_WORD[noun]) return BY_WORD[noun];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return FALLBACK[h % FALLBACK.length];
}
