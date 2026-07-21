import { marked } from "marked";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function renderSafeMarkdown(value: string): string {
  return marked.parse(escapeHtml(value), { breaks: false, gfm: true }) as string;
}
