declare module '@blocknote-core-emoji-data-raw' {
  export interface FrimousseEmoji {
    emoji: string;
    category: number;
    version: number;
    label: string;
    tags: string[];
    countryFlag?: boolean;
    skins?: Record<string, string>;
  }
  export interface FrimousseData {
    locale: string;
    categories: Array<{ index: number; label: string }>;
    skinTones: Record<string, string>;
    emojis: FrimousseEmoji[];
  }
  export function loadFrimousseData(locale: string): Promise<FrimousseData>;
  export function searchEmojis(emojis: FrimousseEmoji[], query: string, locale?: string): FrimousseEmoji[];
}
