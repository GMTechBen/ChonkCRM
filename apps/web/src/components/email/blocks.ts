// Block model for the visual email builder. Blocks serialize to `design` (JSON)
// for round-tripping and render to `body` (HTML) for sending.

export type BlockType = "heading" | "text" | "button" | "image" | "divider" | "spacer";

export interface Block {
  id: string;
  type: BlockType;
  props: Record<string, string>;
}

export const BLOCK_META: { type: BlockType; label: string; icon: string }[] = [
  { type: "heading", label: "Heading", icon: "Heading" },
  { type: "text", label: "Text", icon: "Type" },
  { type: "button", label: "Button", icon: "MousePointerClick" },
  { type: "image", label: "Image", icon: "Image" },
  { type: "divider", label: "Divider", icon: "Minus" },
  { type: "spacer", label: "Spacer", icon: "MoveVertical" },
];

let seq = 0;
export function newBlock(type: BlockType): Block {
  seq += 1;
  const id = `b${Date.now().toString(36)}${seq}`;
  const defaults: Record<BlockType, Record<string, string>> = {
    heading: { text: "Your heading", align: "left" },
    text: { text: "Write your message here. Use merge tokens like {{first_name}} to personalize.", align: "left" },
    button: { label: "Donate now", url: "https://", align: "center" },
    image: { src: "", alt: "", align: "center" },
    divider: {},
    spacer: { size: "24" },
  };
  return { id, type, props: { ...defaults[type] } };
}

function esc(s: string) {
  return (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Render a single block to email-safe HTML. */
export function renderBlock(b: Block): string {
  const align = b.props.align || "left";
  switch (b.type) {
    case "heading":
      return `<h1 style="margin:0 0 12px;font-size:24px;font-weight:700;color:#111827;text-align:${align}">${esc(b.props.text)}</h1>`;
    case "text":
      return `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151;text-align:${align}">${esc(b.props.text).replace(/\n/g, "<br/>")}</p>`;
    case "button":
      return `<div style="text-align:${align};margin:8px 0 16px"><a href="${esc(b.props.url)}" style="display:inline-block;background:#2f7d4f;color:#fff;text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:600;font-size:15px">${esc(b.props.label)}</a></div>`;
    case "image":
      return b.props.src
        ? `<div style="text-align:${align};margin:0 0 14px"><img src="${esc(b.props.src)}" alt="${esc(b.props.alt)}" style="max-width:100%;border-radius:8px"/></div>`
        : `<div style="text-align:${align};margin:0 0 14px;color:#9ca3af;font-size:13px">[image]</div>`;
    case "divider":
      return `<hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0"/>`;
    case "spacer":
      return `<div style="height:${b.props.size || "24"}px"></div>`;
  }
}

/** Render all blocks into a wrapped, email-safe HTML document body. */
export function renderEmail(blocks: Block[]): string {
  const inner = blocks.map(renderBlock).join("\n");
  return `<div style="max-width:600px;margin:0 auto;padding:24px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">\n${inner}\n</div>`;
}

/** Substitute sample values so previews look real. */
export function fillTokens(html: string): string {
  return html
    .replaceAll("{{first_name}}", "Dana")
    .replaceAll("{{last_name}}", "Rider")
    .replaceAll("{{display_name}}", "Dana Rider")
    .replaceAll("{{email}}", "dana@example.org");
}
