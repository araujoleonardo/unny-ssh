import logo from "../assets/identidade/unny-ssh-logo-fundo-escuro.svg";
import symbol from "../assets/identidade/unny-ssh-simbolo-fundo-escuro.svg";
import mark from "../assets/identidade/unny-ssh-icone.svg";

const variants = {
  full: { url: logo, width: 408, height: 96 },
  compact: { url: symbol, width: 112, height: 96 },
  mark: { url: mark, width: 128, height: 128 },
};

/** Render vector brand assets from the visual identity kit. */
export function brand(
  variant: keyof typeof variants = "full",
  decorative = false,
) {
  const asset = variants[variant];
  const alt = decorative ? "" : "unny-ssh";
  const aria = decorative ? ' aria-hidden="true"' : "";
  return `<img class="brand brand-${variant}" src="${asset.url}" width="${asset.width}" height="${asset.height}" alt="${alt}"${aria} draggable="false" />`;
}
