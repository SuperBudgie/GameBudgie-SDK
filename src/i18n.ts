import type { GameManifest, InputConfig } from "./protocol.js";

const en = {
  menu: "Menu",
  controls: "Controls",
  seek: "Preview position",
  pause: "Pause",
  playGame: "Play game",
  pausePreview: "Pause preview",
  resumePreview: "Resume preview",
  paused: "Game paused",
  resume: "Resume",
  restart: "Restart",
  mute: "Mute",
  unmute: "Unmute",
  volume: "Volume",
  fullscreen: "Fullscreen",
  exitFullscreen: "Exit fullscreen",
  share: "Share",
  saveCopy: "Save a copy",
  fileHint: "Save this game as an HTML file to share with friends. They can open it in a browser.",
  cancel: "Cancel",
  close: "Close",
  shareHeading: "Share this game?",
  copyLink: "Copy link",
  imageOmitted: "The image will not be included.",
  copied: "Link copied",
  loading: "Loading game",
  error: "Game could not load",
  movement: "Move",
  language: "Language",
};

/** Built-in player and input labels keyed by UI function. */
export type Messages = typeof en;
const catalogs = new Map<string, Partial<Messages>>([
  ["en", en],
  [
    "es",
    {
      menu: "Menú",
      controls: "Controles",
      seek: "Posición del vídeo",
      pause: "Pausar",
      playGame: "Jugar",
      pausePreview: "Pausar vista previa",
      resumePreview: "Reanudar vista previa",
      paused: "Juego en pausa",
      resume: "Continuar",
      restart: "Reiniciar",
      mute: "Silenciar",
      unmute: "Activar sonido",
      volume: "Volumen",
      fullscreen: "Pantalla completa",
      exitFullscreen: "Salir de pantalla completa",
      share: "Compartir",
      saveCopy: "Guardar una copia",
      fileHint:
        "Guarda el juego como archivo HTML y compártelo con tus amigos. Podrán abrirlo en su navegador.",
      cancel: "Cancelar",
      close: "Cerrar",
      shareHeading: "¿Compartir este juego?",
      copyLink: "Copiar enlace",
      imageOmitted: "No se incluirá la imagen.",
      copied: "Enlace copiado",
      loading: "Cargando juego",
      error: "No se pudo cargar el juego",
      movement: "Movimiento",
      language: "Idioma",
    },
  ],
  [
    "zh-Hans",
    {
      menu: "菜单",
      controls: "控制",
      seek: "预览进度",
      pause: "暂停",
      playGame: "开始游戏",
      pausePreview: "暂停预览",
      resumePreview: "继续预览",
      paused: "游戏已暂停",
      resume: "继续",
      restart: "重新开始",
      mute: "静音",
      unmute: "取消静音",
      volume: "音量",
      fullscreen: "全屏",
      exitFullscreen: "退出全屏",
      share: "分享",
      saveCopy: "保存副本",
      fileHint: "将游戏保存为 HTML 文件并分享给好友。好友可以直接用浏览器打开。",
      cancel: "取消",
      close: "关闭",
      shareHeading: "分享这个游戏？",
      copyLink: "复制链接",
      imageOmitted: "本次分享不包含图片。",
      copied: "链接已复制",
      loading: "正在加载游戏",
      error: "游戏加载失败",
      movement: "移动",
      language: "语言",
    },
  ],
]);

/** Canonicalize BCP 47 tags; invalid preferences fall back to English. */
export function normalizeLocale(locale: string): string {
  try {
    return Intl.getCanonicalLocales(locale)[0] ?? "en";
  } catch {
    return "en";
  }
}

/** Build a deduplicated lookup order from the preferred locale to English. */
export function localeChain(locale: string): string[] {
  const canonical = normalizeLocale(locale);
  const parsed = new Intl.Locale(canonical);
  const maximized = parsed.maximize();
  return [
    ...new Set([
      canonical,
      parsed.baseName,
      parsed.script
        ? parsed.language + "-" + parsed.script
        : maximized.script
          ? parsed.language + "-" + maximized.script
          : parsed.language,
      parsed.language,
      "en",
    ]),
  ];
}

/**
 * Merge translations into a locale's existing catalog.
 *
 * @param locale - BCP 47 language tag.
 * @param messages - Overrides for built-in labels.
 * @throws An error if the locale is invalid.
 */
export function registerMessages(locale: string, messages: Partial<Messages>): void {
  const tag = Intl.getCanonicalLocales(locale)[0];
  if (!tag) throw new Error("Invalid locale");
  catalogs.set(tag, { ...catalogs.get(tag), ...messages });
}

/** Resolve each built-in label independently using the locale fallback chain. */
export function messagesFor(locale: string): Messages {
  // Apply broad fallbacks first so regional catalogs can override individual labels.
  return Object.assign(
    {},
    en,
    ...localeChain(locale)
      .reverse()
      .map((tag) => catalogs.get(tag)),
  );
}

/**
 * Resolve the page metadata and action labels without changing the game's input bindings.
 *
 * @param manifest - Game metadata with optional translations.
 * @param locale - Preferred language tag.
 * @returns Localized metadata with manifest defaults for untranslated fields.
 */
export function localizedGame(
  manifest: GameManifest,
  locale: string,
): { title: string; description: string; input: InputConfig } {
  const translations = new Map(
    Object.entries(manifest.translations ?? {}).map(([tag, value]) => [normalizeLocale(tag), value]),
  );
  const result: NonNullable<GameManifest["translations"]>[string] = {};
  // Merge from fallback to most specific so a locale can override just the title.
  for (const tag of localeChain(locale).reverse()) Object.assign(result, translations.get(tag));
  return {
    title: result.title ?? manifest.title,
    description: result.description ?? manifest.description,
    input: { ...manifest.input, ...(result.actions ? { actions: result.actions } : {}) },
  };
}

/** Infer text direction from the locale's likely script. */
export function textDirection(locale: string): "ltr" | "rtl" {
  const script = new Intl.Locale(normalizeLocale(locale)).maximize().script;
  return ["Arab", "Hebr", "Thaa", "Nkoo", "Adlm", "Syrc", "Rohg"].includes(script ?? "") ? "rtl" : "ltr";
}
