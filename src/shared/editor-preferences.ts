export const editorModes = ["source", "live", "split", "reading"] as const;
export type EditorMode = typeof editorModes[number];
export const fontSizes = [0, 12, 14, 16, 18, 20, 24, 28, 32] as const;

export function isEditorMode(value: unknown): value is EditorMode {
  return editorModes.some(mode => mode === value);
}

export interface EditorPreferences {
  language: "en" | "tr";
  defaultMode: EditorMode;
  wordWrap: boolean;
  lineNumbers: boolean;
  showGitIndicators: boolean;
  fontSize: number;
  copyFormat: "markdown" | "plain";
}

export const editorDefaults: EditorPreferences = {
  language: "en", defaultMode: "live", wordWrap: true, lineNumbers: true, showGitIndicators: true, fontSize: 0,
  copyFormat: "markdown",
};

export function parseEditorPreference(key: unknown, value: unknown): Partial<EditorPreferences> | undefined {
  switch (key) {
    case "fontSize": return typeof value === "number" && fontSizes.some(size => size === value) ? { fontSize: value } : undefined;
    case "language": return value === "en" || value === "tr" ? { language: value } : undefined;
    case "copyFormat": return value === "markdown" || value === "plain" ? { copyFormat: value } : undefined;
    case "defaultMode": return isEditorMode(value) ? { defaultMode: value } : undefined;
    case "wordWrap":
    case "lineNumbers":
    case "showGitIndicators": return typeof value === "boolean" ? { [key]: value } : undefined;
  }
}
