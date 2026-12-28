/** Build the same left-to-right wordmark for the toolbar and missing-media fallback. */
export function createWordmark(): HTMLSpanElement {
  const brand = document.createElement("span");
  brand.className = "brand";
  brand.dir = "ltr";
  const suffix = document.createElement("b");
  suffix.textContent = "Budgie";
  brand.append("Game", suffix);
  return brand;
}
