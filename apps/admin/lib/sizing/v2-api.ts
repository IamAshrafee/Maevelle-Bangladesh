import type {
  CategorySizingDefaultRowDto,
  CreateSizeGuideV2Input,
  ProductSizeGuideSummaryDto,
  SizeGuideArchiveImpactDto,
  SizeGuideDetailV2Dto,
  SizeGuideListV2Dto,
  SizeGuidePublishPreviewV2Dto,
  SizeGuideUsageDto,
  SizeGuideVersionDetailDto,
  SizingAttentionListV2Dto,
  UpdateCategorySizingDefaultInput,
  UpdateProductSizeGuideInput,
  UpdateSizeGuideV2Input,
} from '@maevelle/contracts/sizing';

import { fetchApiData } from '@/lib/api';

function buildQuery(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && v !== '') params.set(k, String(v));
  }
  const q = params.toString();
  return q ? `?${q}` : '';
}

export function fetchGuidesV2(params: {
  page?: number;
  pageSize?: number;
  status?: 'ACTIVE' | 'ARCHIVED' | 'ALL';
  pubState?: 'DRAFT' | 'PUBLISHED' | 'UNPUBLISHED_CHANGES' | 'ALL';
  sort?: 'UPDATED_DESC' | 'NAME_ASC' | 'USAGE_DESC';
  search?: string;
} = {}): Promise<SizeGuideListV2Dto> {
  return fetchApiData<SizeGuideListV2Dto>(`/admin/sizing/v2/guides${buildQuery(params)}`);
}

export function fetchGuideDetailV2(guideId: string): Promise<SizeGuideDetailV2Dto> {
  return fetchApiData<SizeGuideDetailV2Dto>(`/admin/sizing/v2/guides/${guideId}`);
}

export function createGuideV2(
  input: CreateSizeGuideV2Input,
): Promise<{ id: string; draftVersionId: string }> {
  return fetchApiData<{ id: string; draftVersionId: string }>('/admin/sizing/v2/guides', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateGuideV2(
  guideId: string,
  input: UpdateSizeGuideV2Input,
): Promise<SizeGuideDetailV2Dto> {
  return fetchApiData<SizeGuideDetailV2Dto>(`/admin/sizing/v2/guides/${guideId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function fetchGuidePublishPreviewV2(guideId: string): Promise<SizeGuidePublishPreviewV2Dto> {
  return fetchApiData<SizeGuidePublishPreviewV2Dto>(
    `/admin/sizing/v2/guides/${guideId}/publish-preview`,
    { method: 'POST' },
  );
}

export function publishGuideV2(
  guideId: string,
  expectedDraftLockVersion: number,
): Promise<SizeGuideDetailV2Dto> {
  return fetchApiData<SizeGuideDetailV2Dto>(`/admin/sizing/v2/guides/${guideId}/publish`, {
    method: 'POST',
    body: JSON.stringify({ expectedDraftLockVersion }),
  });
}

export function discardGuideDraftV2(guideId: string): Promise<SizeGuideDetailV2Dto> {
  return fetchApiData<SizeGuideDetailV2Dto>(`/admin/sizing/v2/guides/${guideId}/discard-draft`, {
    method: 'POST',
  });
}

export function duplicateGuideV2(
  guideId: string,
  name?: string,
): Promise<{ id: string; draftVersionId: string }> {
  return fetchApiData<{ id: string; draftVersionId: string }>(
    `/admin/sizing/v2/guides/${guideId}/duplicate`,
    {
      method: 'POST',
      body: JSON.stringify(name ? { name } : {}),
    },
  );
}

export function fetchGuideArchiveImpactV2(guideId: string): Promise<SizeGuideArchiveImpactDto> {
  return fetchApiData<SizeGuideArchiveImpactDto>(
    `/admin/sizing/v2/guides/${guideId}/archive-impact`,
  );
}

export function archiveGuideV2(guideId: string): Promise<{ ok: true }> {
  return fetchApiData<{ ok: true }>(`/admin/sizing/v2/guides/${guideId}/archive`, {
    method: 'POST',
  });
}

export function restoreGuideV2(guideId: string): Promise<{ ok: true }> {
  return fetchApiData<{ ok: true }>(`/admin/sizing/v2/guides/${guideId}/restore`, {
    method: 'POST',
  });
}

export function fetchGuideVersionV2(
  guideId: string,
  versionId: string,
): Promise<SizeGuideVersionDetailDto> {
  return fetchApiData<SizeGuideVersionDetailDto>(
    `/admin/sizing/v2/guides/${guideId}/versions/${versionId}`,
  );
}

export function restoreGuideVersionAsDraftV2(
  guideId: string,
  versionId: string,
): Promise<SizeGuideDetailV2Dto> {
  return fetchApiData<SizeGuideDetailV2Dto>(
    `/admin/sizing/v2/guides/${guideId}/versions/${versionId}/restore-draft`,
    { method: 'POST' },
  );
}

export function fetchGuideUsageV2(
  guideId: string,
  params: { page?: number; pageSize?: number } = {},
): Promise<SizeGuideUsageDto> {
  return fetchApiData<SizeGuideUsageDto>(
    `/admin/sizing/v2/guides/${guideId}/usage${buildQuery(params)}`,
  );
}

export function fetchCategorySizingDefaultsV2(): Promise<readonly CategorySizingDefaultRowDto[]> {
  return fetchApiData<readonly CategorySizingDefaultRowDto[]>('/admin/sizing/v2/category-defaults');
}

export function updateCategorySizingDefaultV2(
  categoryId: string,
  input: UpdateCategorySizingDefaultInput,
): Promise<{ ok: true }> {
  return fetchApiData<{ ok: true }>(`/admin/sizing/v2/categories/${categoryId}/default`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export function fetchSizingAttentionV2(params: {
  page?: number;
  pageSize?: number;
} = {}): Promise<SizingAttentionListV2Dto> {
  return fetchApiData<SizingAttentionListV2Dto>(`/admin/sizing/v2/attention${buildQuery(params)}`);
}

export function fetchProductSizeGuideV2(productId: string): Promise<ProductSizeGuideSummaryDto> {
  return fetchApiData<ProductSizeGuideSummaryDto>(`/admin/catalog/products/${productId}/size-guide`);
}

export function updateProductSizeGuideV2(
  productId: string,
  input: UpdateProductSizeGuideInput,
): Promise<ProductSizeGuideSummaryDto> {
  return fetchApiData<ProductSizeGuideSummaryDto>(
    `/admin/catalog/products/${productId}/size-guide`,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  );
}
