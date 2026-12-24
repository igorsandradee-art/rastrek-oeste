// Escolha da imagem do veículo: modelo + geração/ano quando houver; senão, imagem genérica da categoria.
export interface CatalogModel { id: string; brand_id: string; category_id: string; name: string; generation?: string | null; year_from: number | null; year_to: number | null; image_url: string | null }

/** Imagem mais específica disponível para o modelo escolhido e o ano informado. */
export function modelImage(models: CatalogModel[], modelId?: string | null, year?: number | null): string | null {
  const m = modelId ? models.find((x) => x.id === modelId) : null;
  if (!m) return null;
  const same = models.filter((x) => x.brand_id === m.brand_id && x.category_id === m.category_id && x.name === m.name && x.image_url);
  if (year) {
    const hit = same.find((x) => (x.year_from == null || year >= x.year_from) && (x.year_to == null || year <= x.year_to));
    if (hit) return hit.image_url;
  }
  return m.image_url ?? same[0]?.image_url ?? null;
}

/** Lista de modelos sem repetir o mesmo nome de várias gerações (a geração é escolhida pelo ano). */
export const uniqueModels = <T extends CatalogModel>(list: T[]) => list.filter((m, i) => list.findIndex((x) => x.name === m.name && x.brand_id === m.brand_id && x.category_id === m.category_id) === i);
