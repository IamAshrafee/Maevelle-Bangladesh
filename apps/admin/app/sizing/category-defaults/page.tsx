import type { Metadata } from 'next';
import { CategoryDefaultsV2 } from '@/components/sizing/v2/category-defaults';

export const metadata: Metadata = {
  title: 'Category Defaults · Sizing · Maevelle',
};

export default function SizingCategoryDefaultsPage() {
  return <CategoryDefaultsV2 />;
}
