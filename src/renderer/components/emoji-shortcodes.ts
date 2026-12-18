import { isBlockedEmoji } from '../../shared/emoji-filter.js';

/**
 * Inline emoji autocomplete — help TEXT (customize-and-style-your-content):
 * "Type : followed by the name of the emoji you want, like :fire for 🔥.
 *  You can also use a custom emoji."
 * Curated shortcodes (content data, not measured UI); every glyph exists in
 * IconPicker's EMOJI_CATEGORIES. Aliases included where common.
 */
export const EMOJI_SHORTCODES: Record<string, string> = {
  // help examples first
  fire: '🔥',
  clapping: '👏',
  // faces
  smile: '😄', grin: '😁', joy: '😂', rofl: '🤣', wink: '😉', blush: '😊',
  heart_eyes: '😍', kissing_heart: '😘', thinking: '🤔', sunglasses: '😎',
  party: '🥳', star_struck: '🤩', zany: '🤪', upside_down: '🙃', expressionless: '😑',
  neutral: '😐', confused: '😕', worried: '😟', sad: '😢', cry: '😭',
  angry: '😠', rage: '😡', scream: '😱', flush: '😳', hug: '🤗',
  shushing: '🤫', lying: '🤥', yawning: '🥱', sleeping: '😴', drooling: '🤤',
  nerd: '🤓', monocle: '🧐', clown: '🤡', ghost: '👻', alien: '👽',
  robot: '🤖', skull: '💀', firecracker: '🎉', sparkles: '✨', star: '⭐',
  glowing_star: '🌟', dizzy: '💫', heart: '❤️', blue_heart: '💙', green_heart: '💚',
  yellow_heart: '💛', purple_heart: '💜', orange_heart: '🧡', black_heart: '🖤',
  broken_heart: '💔', two_hearts: '💕', sparkling_heart: '💖', heartbeat: '💓',
  // gestures
  thumbs_up: '👍', thumbsup: '👍', '+1': '👍', thumbs_down: '👎', '-1': '👎',
  ok_hand: '👌', pinched_fingers: '🤌', crossed_fingers: '🤞', love_you_gesture: '🤟',
  horns: '🤘', point_up: '☝️', point_right: '👉', point_left: '👈', point_down: '👇',
  wave: '👋', pray: '🙏', muscle: '💪', handshake: '🤝', clap: '👏',
  raised_hands: '🙌', fold_hands: '🙏', salute: '🫡', fingers_crossed: '🤞',
  // nature & animals
  sun: '🌞', moon: '🌙', crescent_moon: '🌙', earth_americas: '🌎', globe: '🌐',
  cloud: '☁️', rain: '🌧️', snowflake: '❄️', lightning: '⚡',
  flame: '🔥', droplet: '💧', ocean: '🌊', seedling: '🌱', four_leaf_clover: '🍀',
  herb: '🌿', palm_tree: '🌴', cactus: '🌵', rose: '🌹', tulip: '🌷',
  sunflower: '🌻', cherry_blossom: '🌸', maple_leaf: '🍁', fallen_leaf: '🍂',
  dog: '🐶', cat: '🐱', fox: '🦊', bear: '🐻', panda_face: '🐼',
  koala: '🐨', tiger: '🐯', lion_face: '🦁', cow: '🐮', pig: '🐷',
  frog: '🐸', monkey_face: '🐵', chicken: '🐔', penguin: '🐧', bird: '🐦',
  butterfly: '🦋', bug: '🐛', bee: '🐝', lady_beetle: '🐞', turtle: '🐢',
  snake: '🐍', octopus: '🐙', dolphin: '🐳', whale: '🐳', rocket: '🚀',
  // food
  apple: '🍎', green_apple: '🍏', tangerine: '🍊', lemon: '🍋', banana: '🍌',
  watermelon: '🍉', grapes: '🍇', strawberries: '🍓', cherries: '🍒', peach: '🍑',
  mango: '🥭', pineapple: '🍍', coconut: '🥥', tomato: '🍅', avocado: '🥑',
  pizza: '🍕', hamburger: '🍔', fries: '🍟', taco: '🌮', burrito: '🌯',
  sandwich: '🥪', pasta: '🍜', sushi: '🍣', bento: '🍱', rice_cracker: '🍘',
  bread: '🍞', croissant: '🥐', pancake: '🥞', egg: '🍳', bacon: '🥓',
  cake: '🎂', cookie: '🍪', doughnut: '🍩', candy: '🍬', chocolate_bar: '🍫',
  popcorn: '🍿', coffee: '☕', tea: '🍵', beer: '🍺', wine_glass: '🍷',
  // activities & objects
  soccer: '⚽', basketball: '🏀', baseball: '⚾', football: '🏈', tennis: '🎾',
  video_game: '🎮', game_die: '🎲', jigsaw: '🧩', trophy: '🏆', medal: '🏅',
  first_place_medal: '🥇', dart: '🎯', artist_palette: '🎨', movie_camera: '🎬',
  guitar: '🎸', drum: '🥁', microphone: '🎤', headphones: '🎧',
  book: '📖', books: '📚', memo: '📝', pencil: '✏️', pushpin: '📌',
  paperclip: '📎', scissors: '✂️', lock: '🔒', unlock: '🔓', key: '🔑',
  hammer: '🔨', wrench: '🔧', gear: '⚙️', bulb: '💡', battery: '🔋',
  computer: '💻', desktop_computer: '🖥️', keyboard: '⌨️', phone: '📱', telephone: '📞',
  camera: '📷', flashlight: '🔦', candle: '🕯️', bell: '🔔', megaphone: '📣',
  hourglass: '⌛', alarm_clock: '⏰', watch: '⌚', calendar: '📅', envelope: '📧',
  inbox: '📥', package: '📦', trash: '🗑️', link: '🔗', chain: '⛓️',
  shield: '🛡️', crown: '👑', gem: '💎', money_bag: '💰', credit_card: '💳',
  chart: '📈', bar_chart: '📊', clipboard: '📋', folder: '📁', file_folder: '📂',
  magnifying_glass: '🔍', flashlight2: '🔦', pillow: '🛌', bed: '🛏️', door: '🚪',
  // symbols & misc
  check: '✅', white_check_mark: '✅', heavy_check_mark: '✔️', x: '❌', cross_mark: '❌',
  question: '❓', exclamation: '❗', warning: '⚠️', banned: '🚫', radioactive: '☢️',
  arrow_up: '⬆️', arrow_down: '⬇️', arrow_left: '⬅️', arrow_right: '➡️',
  infinity: '♾️', recycle: '♻️', peace: '☮️', yin_yang: '☯️', sparkle: '✨',
  hundred: '💯', bangbang: '‼️', thinking_face: '🤔', arrow_right_hook: '↪️',
  rocket2: '🚀', boomerang: '🪃', magic_wand: '🪄', mirror_ball: '🪩', test_tube: '🧪',
  microscope: '🔬', telescope: '🔭', satellite: '📡', pill: '💊', syringe: '💉',
  stethoscope: '🩺', bandage: '🩹', crutch: '🩼', broom: '🧹', basket: '🧺',
  shopping_trolley: '🛒', candle2: '🕯️', soap: '🧼', ladder: '🪜', anchor: '⚓',
  sailboat: '⛵', canoe: '🛶', car: '🚗', taxi: '🚕', bus: '🚌',
  train2: '🚆', airplane: '✈️', ship: '🚢', bike: '🚲', scooter: '🛴',
  delivery_truck: '🚚', fire_engine: '🚒', police_car: '🚓', ambulance: '🚑',
  construction: '🚧', traffic_light: '🚦', world_map: '🗺️', compass: '🧭',
  mountain: '⛰️', volcano: '🌋', camping: '🏕️', beach: '🏖️', desert_island: '🏝️',
  cityscape: '🏙️', sunrise: '🌅', sunset: '🌇', milky_way: '🌌', ringed_planet: '🪐',
};

/** Glyphs matching a `:query` (prefix matches first), max 24 — insertion order when empty. */
export function emojiMatches(query: string): string[] {
  const q = query.trim().toLowerCase();
  const entries = Object.entries(EMOJI_SHORTCODES).filter(([, glyph]) => !isBlockedEmoji(glyph));
  if (!q) return entries.slice(0, 24).map(([, glyph]) => glyph);
  const prefix = entries.filter(([key]) => key.startsWith(q));
  const contains = entries.filter(([key]) => !key.startsWith(q) && key.includes(q));
  return [...prefix, ...contains].slice(0, 24).map(([, glyph]) => glyph);
}

/** Shortcode label for a glyph (menu rows), best effort. */
export function emojiLabel(glyph: string): string {
  if (isBlockedEmoji(glyph)) return '';
  const hit = Object.keys(EMOJI_SHORTCODES).find((key) => EMOJI_SHORTCODES[key] === glyph);
  return hit ? `:${hit}` : '';
}
