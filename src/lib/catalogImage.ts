/** Catalog paths are relative to the deployment base, including on GitHub Pages. */
export function catalogImageUrl(imagePath: string): string {
  return `${import.meta.env.BASE_URL}${imagePath}`;
}
